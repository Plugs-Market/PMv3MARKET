import { keepAlive, sleep } from "./keep-alive.server";
import { reconcileOpenTickets, DELETED_CHANNEL_CLOSER } from "@/lib/discord/ticket-channel-state";
// Discord Interactions endpoint
// Verifies Ed25519 signatures from Discord and handles button clicks.
// Must be deployed with verify_jwt = false (set in config.toml).

import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-signature-ed25519, x-signature-timestamp",
};

// ===== Ed25519 verification (Web Crypto) =====
const hexToBytes = (hex: string): any => {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
};

async function verifySignature(publicKeyHex: string, signatureHex: string, timestamp: string, body: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      hexToBytes(publicKeyHex),
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    const data = new TextEncoder().encode(timestamp + body);
    return await crypto.subtle.verify("Ed25519", key, hexToBytes(signatureHex), data);
  } catch (e) {
    console.error("verifySignature error", e);
    return false;
  }
}

// ===== Discord API helper (bot token) =====
async function discordBot(path: string, token: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; body: any }> {
  const res = await fetch(`https://discord.com/api/v10${path}`, {
    ...init,
    headers: {
      "Authorization": `Bot ${token}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  let body: any = null;
  try { body = await res.json(); } catch { /* empty body */ }
  return { ok: res.ok, status: res.status, body };
}

// ===== Decrypt bot token (mirror of admin-discord) =====
async function decrypt(encrypted: string): Promise<string> {
  const raw = process.env["AES_ENCRYPTION_KEY"]!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  const data = Uint8Array.from(atob(encrypted), (c) => c.charCodeAt(0));
  const iv = data.slice(0, 12);
  const ct = data.slice(12);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return new TextDecoder().decode(plain);
}

// Sync new messages from a Discord ticket channel into our DB (idempotent upsert)
async function syncTicketChannel(supabase: any, token: string, ticket: any): Promise<number> {
  let after: string = ticket.last_synced_message_id || "0";
  let total = 0;
  for (let i = 0; i < 30; i++) {
    const r = await fetch(`https://discord.com/api/v10/channels/${ticket.channel_id}/messages?limit=100&after=${after}`, {
      headers: { Authorization: `Bot ${token}` },
    });
    if (!r.ok) break;
    const arr = await r.json();
    if (!Array.isArray(arr) || arr.length === 0) break;
    const sorted = [...arr].sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
    const rows = sorted.map((m: any) => ({
      ticket_id: ticket.id,
      discord_message_id: m.id,
      author_discord_id: m.author?.id || null,
      author_username: m.author?.global_name || m.author?.username || null,
      author_avatar_url: m.author?.avatar
        ? `https://cdn.discordapp.com/avatars/${m.author.id}/${m.author.avatar}.png`
        : (m.author?.id ? `https://cdn.discordapp.com/embed/avatars/${(BigInt(m.author.id) >> 22n) % 6n}.png` : null),
      author_is_bot: m.author?.bot === true,
      content: m.content || "",
      attachments: Array.isArray(m.attachments) ? m.attachments.map((a: any) => ({
        id: a.id, filename: a.filename, url: a.url, proxy_url: a.proxy_url, content_type: a.content_type, size: a.size,
      })) : [],
      embeds: Array.isArray(m.embeds) ? m.embeds : [],
      message_created_at: m.timestamp || null,
    }));
    if (rows.length) {
      await supabase.from("discord_ticket_messages").upsert(rows, { onConflict: "ticket_id,discord_message_id" });
      total += rows.length;
      after = sorted[sorted.length - 1].id;
    }
    if (arr.length < 100) break;
  }
  await supabase.from("discord_tickets").update({
    last_synced_message_id: after !== "0" ? after : ticket.last_synced_message_id,
    last_synced_at: new Date().toISOString(),
  }).eq("id", ticket.id);
  return total;
}

export async function handleDiscordInteractions(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const signature = req.headers.get("x-signature-ed25519");
  const timestamp = req.headers.get("x-signature-timestamp");
  const rawBody = await req.text();

  const supabase = createClient<any>(
    process.env["SUPABASE_URL"]!,
    process.env["SUPABASE_SERVICE_ROLE_KEY"]!,
  );

  // Load Discord config (public_key + bot token)
  const { data: cfg } = await supabase
    .from("discord_config")
    .select("public_key, bot_token_encrypted, application_id")
    .eq("id", 1)
    .maybeSingle();

  if (!cfg?.public_key) {
    return new Response("Public key not configured", { status: 401 });
  }

  if (!signature || !timestamp) {
    return new Response("Missing signature", { status: 401 });
  }

  const valid = await verifySignature(cfg.public_key, signature, timestamp, rawBody);
  if (!valid) {
    return new Response("Invalid request signature", { status: 401 });
  }

  let interaction: any;
  try { interaction = JSON.parse(rawBody); } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  // Type 1 = PING
  if (interaction.type === 1) {
    return new Response(JSON.stringify({ type: 1 }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  // Type 3 = MESSAGE_COMPONENT (button click)
  if (interaction.type === 3) {
    const customId: string = interaction.data?.custom_id || "";
    const guildId: string | undefined = interaction.guild_id;
    const memberUserId: string | undefined = interaction.member?.user?.id;
    const memberUsername: string | undefined = interaction.member?.user?.global_name || interaction.member?.user?.username;
    const memberAvatar: string | undefined = interaction.member?.user?.avatar
      ? `https://cdn.discordapp.com/avatars/${memberUserId}/${interaction.member.user.avatar}.png`
      : undefined;
    const channelId: string | undefined = interaction.channel_id;

    // ===== Ticket buttons =====
    if (customId.startsWith("ticket_open_") || customId.startsWith("ticket_close_") || customId.startsWith("ticket_save_") || customId.startsWith("ticket_confirm_close_")) {
      if (!cfg.bot_token_encrypted) {
        return new Response(JSON.stringify({ type: 4, data: { content: "⚠️ Bot non configuré.", flags: 64 } }), { headers: { "Content-Type": "application/json" } });
      }
      let token: string;
      try { token = await decrypt(cfg.bot_token_encrypted); } catch {
        return new Response(JSON.stringify({ type: 4, data: { content: "⚠️ Bot token indisponible.", flags: 64 } }), { headers: { "Content-Type": "application/json" } });
      }

      // --- Open ticket ---
      if (customId.startsWith("ticket_open_")) {
        const buttonId = customId.substring("ticket_open_".length);
        const appId = cfg.application_id || interaction.application_id;
        const interactionToken = interaction.token;
        const sourceEmbeds: any[] = Array.isArray(interaction.message?.embeds) ? interaction.message.embeds : [];
        const sourceMessageUrl = guildId && channelId && interaction.message?.id
          ? `https://discord.com/channels/${guildId}/${channelId}/${interaction.message.id}`
          : null;

        // The result is recorded; it is sent inline (type 4) when the work ends
        // within Discord's 3 s window, otherwise patched onto the deferred reply.
        let resultText: string | null = null;
        const patchOriginal = async (content: string) => {
          try {
            const r = await fetch(`https://discord.com/api/v10/webhooks/${appId}/${interactionToken}/messages/@original`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ content }),
            });
            if (!r.ok) console.error("followup patch failed", r.status, await r.text().catch(() => ""));
          } catch (e) { console.error("followup patch error", e); }
        };
        const followup = async (content: string) => { resultText = content; };

        const work = async () => {
          try {
            const { data: btn } = await supabase
              .from("discord_ticket_buttons")
              .select("*, panel:discord_ticket_panels(*)")
              .eq("id", buttonId)
              .maybeSingle();
            if (!btn || !btn.panel) return followup("⚠️ Bouton ticket inconnu ou panneau supprimé.");
            const panel = (btn as any).panel;
            if (!panel.enabled) return followup("⚠️ Ce panneau de tickets est désactivé.");
            if (!guildId || !memberUserId) return followup("⚠️ Contexte invalide.");

            const requiredRoles: string[] = Array.isArray(btn.required_role_ids) ? btn.required_role_ids : [];
            if (requiredRoles.length > 0) {
              const memberRoles: string[] = Array.isArray(interaction.member?.roles) ? interaction.member.roles : [];
              const ok = requiredRoles.some((r) => memberRoles.includes(r));
              if (!ok) return followup("⛔ Vous n'avez pas le grade requis pour ouvrir ce ticket.");
            }

            const { data: openRows } = await supabase
              .from("discord_tickets")
              .select("id, channel_id")
              .eq("panel_id", panel.id)
              .eq("creator_discord_id", memberUserId)
              .eq("status", "open")
              .limit(10);
            // A channel deleted by hand in Discord frees the ticket instead of blocking forever.
            const stillOpen = await reconcileOpenTickets(
              (openRows || []) as { id: string; channel_id: string }[],
              async (cid) => (await discordBot(`/channels/${cid}`, token)).status,
              async (ids) => {
                await supabase.from("discord_tickets").update({
                  status: "closed",
                  closed_at: new Date().toISOString(),
                  closed_by_username: DELETED_CHANNEL_CLOSER,
                }).in("id", ids);
              },
            );
            if (stillOpen.length) return followup(`⚠️ Vous avez déjà un ticket ouvert : <#${stillOpen[0].channel_id}>`);

            const overwrites: any[] = [
              { id: guildId, type: 0, deny: "1024" },
              { id: memberUserId, type: 1, allow: "117760" },
            ];
            const allowedRoles: string[] = Array.isArray(btn.allowed_role_ids) ? btn.allowed_role_ids : [];
            for (const rid of allowedRoles) overwrites.push({ id: rid, type: 0, allow: "117760" });

            const cleanSlug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
            const safeName = (cleanSlug(memberUsername || memberUserId || "user") || "user").slice(0, 40);
            const randomId = Math.random().toString(36).slice(2, 8);
            const rawPrefix = btn.channel_prefix || "ticket-";
            const prefix = cleanSlug(rawPrefix);
            const channelName = `${prefix ? prefix + "-" : ""}${safeName}-${randomId}`.replace(/-+/g, "-").slice(0, 95);

            const createRes = await discordBot(`/guilds/${guildId}/channels`, token, {
              method: "POST",
              body: JSON.stringify({
                name: channelName,
                type: 0,
                parent_id: panel.category_id,
                permission_overwrites: overwrites,
                topic: `Ticket • ${panel.name} • ${btn.label}`,
              }),
            });
            if (!createRes.ok) {
              return followup(`❌ Impossible de créer le salon (${createRes.status}). ${createRes.body?.message || ""}`.slice(0, 1900));
            }
            const newChannelId = createRes.body?.id;

            const { data: ticketRow } = await supabase.from("discord_tickets").insert({
              panel_id: panel.id,
              button_id: btn.id,
              panel_name: panel.name,
              button_label: btn.label,
              guild_id: guildId,
              channel_id: newChannelId,
              channel_name: channelName,
              creator_discord_id: memberUserId,
              creator_username: memberUsername || null,
              creator_avatar_url: memberAvatar || null,
              status: "open",
            }).select("id").maybeSingle();
            const ticketId = ticketRow?.id;

            const welcomeText = (btn.welcome_message || "Bonjour {user}, merci d'avoir ouvert un ticket.").replace(/\{user\}/g, `<@${memberUserId}>`);
            await discordBot(`/channels/${newChannelId}/messages`, token, {
              method: "POST",
              body: JSON.stringify({ content: welcomeText, allowed_mentions: { users: [memberUserId] } }),
            });

            // --- Product context: if invoked from a product autopost embed, forward it ---
            const productEmbed = sourceEmbeds.find((e: any) =>
              (e?.footer?.text || "").includes("PLUGS MARKET — Nouveau produit"),
            );
            if (productEmbed) {
              const ctxEmbed: any = {
                title: `🛒 Produit consulté${productEmbed.title ? ` — ${String(productEmbed.title).slice(0, 200)}` : ""}`.slice(0, 256),
                description: productEmbed.description ? String(productEmbed.description).slice(0, 4000) : undefined,
                color: productEmbed.color || 5793266,
                fields: Array.isArray(productEmbed.fields) ? productEmbed.fields.slice(0, 25) : [],
                image: productEmbed.image,
                thumbnail: productEmbed.thumbnail,
                footer: { text: "Contexte du ticket — produit à l'origine de la demande" },
              };
              const components: any[] = [];
              if (sourceMessageUrl) {
                components.push({
                  type: 1,
                  components: [{ type: 2, style: 5, label: "🔗 Voir le post produit", url: sourceMessageUrl }],
                });
              }
              await discordBot(`/channels/${newChannelId}/messages`, token, {
                method: "POST",
                body: JSON.stringify({ embeds: [ctxEmbed], components }),
              });
            }

            if (ticketId) {
              const pinRes = await discordBot(`/channels/${newChannelId}/messages`, token, {
                method: "POST",
                body: JSON.stringify({
                  embeds: [{
                    title: "🛠 Actions admin",
                    description: "Utilisez ces boutons pour gérer ce ticket.",
                    color: panel.color || 5793266,
                  }],
                  components: [{
                    type: 1,
                    components: [
                      { type: 2, style: 4, label: "🔒 Fermer le ticket", custom_id: `ticket_close_${ticketId}` },
                      { type: 2, style: 2, label: "📄 Sauvegarder transcription", custom_id: `ticket_save_${ticketId}` },
                    ],
                  }],
                }),
              });
              if (pinRes.ok && pinRes.body?.id) {
                await supabase.from("discord_tickets").update({ pinned_message_id: pinRes.body.id }).eq("id", ticketId);
                await discordBot(`/channels/${newChannelId}/pins/${pinRes.body.id}`, token, { method: "PUT" });
              }
            }

            if (panel.log_channel_id) {
              await discordBot(`/channels/${panel.log_channel_id}/messages`, token, {
                method: "POST",
                body: JSON.stringify({
                  embeds: [{
                    title: "🎫 Ticket ouvert",
                    color: 3066993,
                    fields: [
                      { name: "Panneau", value: `${panel.name} — ${btn.label}`, inline: false },
                      { name: "Créateur", value: `<@${memberUserId}> (${memberUsername || memberUserId})`, inline: true },
                      { name: "Salon", value: `<#${newChannelId}>`, inline: true },
                    ],
                    timestamp: new Date().toISOString(),
                  }],
                }),
              });
            }

            await followup(`✅ Ticket créé : <#${newChannelId}>`);
          } catch (e) {
            console.error("ticket open error", e);
            await followup("❌ Erreur lors de la création du ticket.");
          }
        };

        // Always defer immediately: Discord's 3 s window includes network, cold start,
        // config load and signature check, so waiting for the work is never safe.
        // The work runs in the background and its result is patched onto the reply.
        const job = (async () => {
          await sleep(150);
          await work();
          await patchOriginal(resultText || "✅ Ticket traité.");
        })();
        void keepAlive(job);
        return new Response(JSON.stringify({ type: 5, data: { flags: 64 } }), { headers: { "Content-Type": "application/json" } });
      }

      // --- Save transcription (no close) ---
      if (customId.startsWith("ticket_save_")) {
        const ticketId = customId.substring("ticket_save_".length);
        const { data: ticket } = await supabase.from("discord_tickets").select("*").eq("id", ticketId).maybeSingle();
        if (!ticket) return new Response(JSON.stringify({ type: 4, data: { content: "⚠️ Ticket introuvable.", flags: 64 } }), { headers: { "Content-Type": "application/json" } });
        // Defer immediately, sync in background, then replace the reply with the result.
        const saveAppId = cfg.application_id || interaction.application_id;
        const saveToken = interaction.token;
        const patchSave = async (content: string) => {
          try {
            const r = await fetch(`https://discord.com/api/v10/webhooks/${saveAppId}/${saveToken}/messages/@original`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ content }),
            });
            if (!r.ok) console.error("save patch failed", r.status, await r.text().catch(() => ""));
          } catch (e) { console.error("save patch error", e); }
        };
        void keepAlive((async () => {
          await sleep(150);
          try {
            const n = await syncTicketChannel(supabase, token, ticket);
            await patchSave(`✅ Transcription sauvegardée dans le panel admin (${n} nouveau${n > 1 ? "x" : ""} message${n > 1 ? "s" : ""}).`);
          } catch (e) {
            console.error("ticket save failed", e);
            await patchSave("⚠️ La sauvegarde de la transcription a échoué. Réessaie dans un instant.");
          }
        })());
        return new Response(JSON.stringify({ type: 5, data: { flags: 64 } }), { headers: { "Content-Type": "application/json" } });
      }

      // --- Close ticket (confirmation step) ---
      if (customId.startsWith("ticket_close_") && !customId.startsWith("ticket_confirm_close_")) {
        const ticketId = customId.substring("ticket_close_".length);
        return new Response(JSON.stringify({
          type: 4,
          data: {
            content: "⚠️ Confirmer la fermeture du ticket ?",
            flags: 64,
            components: [{
              type: 1,
              components: [
                { type: 2, style: 4, label: "Oui, fermer", custom_id: `ticket_confirm_close_${ticketId}` },
              ],
            }],
          },
        }), { headers: { "Content-Type": "application/json" } });
      }

      // --- Confirm close ---
      if (customId.startsWith("ticket_confirm_close_")) {
        const ticketId = customId.substring("ticket_confirm_close_".length);
        const { data: ticket } = await supabase.from("discord_tickets").select("*, panel:discord_ticket_panels(*)").eq("id", ticketId).maybeSingle();
        if (!ticket) return new Response(JSON.stringify({ type: 4, data: { content: "⚠️ Ticket introuvable.", flags: 64 } }), { headers: { "Content-Type": "application/json" } });
        const panel = (ticket as any).panel || {};

        // Fire-and-forget: sync, log, delete channel
        void keepAlive((async () => {
          try {
            // A missing channel must never prevent the ticket from being marked closed.
            await syncTicketChannel(supabase, token, ticket).catch((e) => console.error("ticket sync before close failed", e));
            await supabase.from("discord_tickets").update({
              status: "closed",
              closed_at: new Date().toISOString(),
              closed_by_discord_id: memberUserId || null,
              closed_by_username: memberUsername || null,
            }).eq("id", ticketId);
            // Log
            if (panel.log_channel_id) {
              const durMin = Math.round((Date.now() - new Date(ticket.opened_at).getTime()) / 60000);
              await discordBot(`/channels/${panel.log_channel_id}/messages`, token, {
                method: "POST",
                body: JSON.stringify({
                  embeds: [{
                    title: "🔒 Ticket fermé",
                    color: 15158332,
                    fields: [
                      { name: "Panneau", value: `${ticket.panel_name || ""} — ${ticket.button_label || ""}`, inline: false },
                      { name: "Créateur", value: `<@${ticket.creator_discord_id}> (${ticket.creator_username || ticket.creator_discord_id})`, inline: true },
                      { name: "Fermé par", value: memberUserId ? `<@${memberUserId}>` : "système", inline: true },
                      { name: "Durée", value: `${durMin} min`, inline: true },
                      { name: "Salon", value: `#${ticket.channel_name || ticket.channel_id}`, inline: false },
                    ],
                    footer: { text: `Transcription disponible dans le panel admin · id ${ticketId}` },
                    timestamp: new Date().toISOString(),
                  }],
                }),
              });
            }
            // Wait ~10 s then delete channel
            await new Promise((r) => setTimeout(r, 10000));
            await discordBot(`/channels/${ticket.channel_id}`, token, { method: "DELETE" });
          } catch (e) {
            console.error("ticket close error", e);
          }
        })());

        return new Response(JSON.stringify({
          type: 4,
          data: { content: "🔒 Sauvegarde de la transcription en cours… Ce ticket sera fermé dans environ 10 secondes." },
        }), { headers: { "Content-Type": "application/json" } });
      }
    }

    const { data: act } = await supabase
      .from("discord_button_actions")
      .select("action_type, payload, guild_id")
      .eq("custom_id", customId)
      .maybeSingle();

    if (!act) {
      return new Response(JSON.stringify({
        type: 4,
        data: { content: "⚠️ Aucune action configurée pour ce bouton.", flags: 64 },
      }), { headers: { "Content-Type": "application/json" } });
    }

    const payload = act.payload || {};

    // ----- ephemeral_link: reply with ephemeral message + link button -----
    if (act.action_type === "ephemeral_link") {
      const text: string = payload.text || "Voici votre lien :";
      const url: string = payload.url || "";
      const label: string = payload.label || "Ouvrir";
      const components = url
        ? [{ type: 1, components: [{ type: 2, style: 5, label: label.slice(0, 80), url }] }]
        : [];
      return new Response(JSON.stringify({
        type: 4,
        data: { content: text.slice(0, 2000), flags: 64, components },
      }), { headers: { "Content-Type": "application/json" } });
    }

    // ----- public_message: post a public message in the channel -----
    if (act.action_type === "public_message") {
      const text: string = payload.text || "";
      return new Response(JSON.stringify({
        type: 4,
        data: { content: text.slice(0, 2000) },
      }), { headers: { "Content-Type": "application/json" } });
    }

    // ----- toggle_role: add or remove a role from the clicker -----
    if (act.action_type === "toggle_role") {
      const roleId: string = payload.role_id || "";
      const mode: string = payload.mode || "toggle"; // add | remove | toggle
      if (!guildId || !memberUserId || !roleId || !cfg.bot_token_encrypted) {
        return new Response(JSON.stringify({
          type: 4,
          data: { content: "⚠️ Configuration incomplète pour cette action.", flags: 64 },
        }), { headers: { "Content-Type": "application/json" } });
      }
      let token: string;
      try { token = await decrypt(cfg.bot_token_encrypted); }
      catch {
        return new Response(JSON.stringify({
          type: 4,
          data: { content: "⚠️ Bot token indisponible.", flags: 64 },
        }), { headers: { "Content-Type": "application/json" } });
      }

      const hasRole = (interaction.member?.roles || []).includes(roleId);
      let willAdd = mode === "add" ? true : mode === "remove" ? false : !hasRole;

      const path = `/guilds/${guildId}/members/${memberUserId}/roles/${roleId}`;
      const roleAppId = cfg.application_id || interaction.application_id;
      const roleToken = interaction.token;
      // Defer immediately; the role change runs in background and patches the reply.
      void keepAlive((async () => {
        await sleep(150);
        let msg: string;
        try {
          const r = await discordBot(path, token, { method: willAdd ? "PUT" : "DELETE" });
          msg = r.ok
            ? (willAdd ? `✅ Rôle <@&${roleId}> ajouté.` : `✅ Rôle <@&${roleId}> retiré.`)
            : `❌ Échec (${r.status}). Vérifiez que le rôle du bot est au-dessus de <@&${roleId}>.`;
        } catch (e) {
          console.error("toggle_role error", e);
          msg = "❌ Échec du changement de rôle. Réessayez.";
        }
        try {
          const pr = await fetch(`https://discord.com/api/v10/webhooks/${roleAppId}/${roleToken}/messages/@original`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content: msg }),
          });
          if (!pr.ok) console.error("role patch failed", pr.status, await pr.text().catch(() => ""));
        } catch (e) { console.error("role patch error", e); }
      })());

      return new Response(JSON.stringify({
        type: 5,
        data: { flags: 64 },
      }), { headers: { "Content-Type": "application/json" } });
    }

    // ----- none / fallback -----
    return new Response(JSON.stringify({
      type: 4,
      data: { content: "Action non configurée.", flags: 64 },
    }), { headers: { "Content-Type": "application/json" } });
  }

  // Unknown interaction type
  return new Response(JSON.stringify({ type: 4, data: { content: "Type d'interaction non supporté.", flags: 64 } }), {
    headers: { "Content-Type": "application/json" },
  });
}
