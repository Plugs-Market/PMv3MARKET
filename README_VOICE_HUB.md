# Worker Gateway pour le Hub Vocal Discord

Discord **ne pousse pas** les évènements `VOICE_STATE_UPDATE` via les Interactions webhooks HTTP. Pour détecter quand un membre rejoint le salon "Hub" et lui créer un salon vocal privé à la volée, il faut un petit worker Node.js qui maintient une connexion **Gateway WebSocket** vers Discord.

Ce worker n'a qu'un seul rôle : écouter les évènements vocaux et POSTer un payload à votre Edge Function `discord-voice-hub` qui se charge de toute la logique métier (création / suppression de salons, permissions, etc.) avec le bot token déjà stocké côté backend.

## Hébergement recommandé (gratuit)

- **Railway** (~500h gratuit/mois) — déploiement Docker en 2 clics
- **Fly.io** (3 micro-VM gratuites)
- **Render** (Background Worker free tier)
- N'importe quel VPS / Raspberry Pi

## Variables d'environnement

| Variable        | Valeur                                                                                       |
| --------------- | -------------------------------------------------------------------------------------------- |
| `DISCORD_TOKEN` | Le token de votre bot (le même que celui configuré dans l'admin)                             |
| `WEBHOOK_URL`   | `https://fjnlealojdadgtldlzyy.supabase.co/functions/v1/discord-voice-hub`                    |
| `HUB_SECRETS`   | JSON `{ "<guild_id>": "<webhook_secret>", ... }` — copié depuis chaque page Hub Vocal admin |

## Code (`worker.js`)

```js
import { Client, GatewayIntentBits, Events } from "discord.js";

const SECRETS = JSON.parse(process.env.HUB_SECRETS || "{}");
const WEBHOOK_URL = process.env.WEBHOOK_URL;

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
});

client.on(Events.ClientReady, (c) => console.log("✅ Worker connecté :", c.user.tag));

client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  const guildId = (newState.guild || oldState.guild).id;
  const secret = SECRETS[guildId];
  if (!secret) return; // hub non configuré pour ce serveur

  const userId = newState.id;
  const username = newState.member?.displayName || newState.member?.user?.username || "user";
  const oldChannelId = oldState.channelId || null;
  const newChannelId = newState.channelId || null;
  if (oldChannelId === newChannelId) return;

  // Combien de membres restent dans l'ancien salon ?
  let remaining = 0;
  if (oldChannelId) {
    const ch = oldState.guild.channels.cache.get(oldChannelId);
    remaining = ch?.members?.size ?? 0;
  }

  try {
    const r = await fetch(WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-hub-secret": secret },
      body: JSON.stringify({
        type: "voice_state_update",
        guild_id: guildId,
        user_id: userId,
        username,
        old_channel_id: oldChannelId,
        new_channel_id: newChannelId,
        remaining_members: remaining,
      }),
    });
    if (!r.ok) console.error("webhook err", r.status, await r.text());
  } catch (e) {
    console.error("webhook failed", e);
  }
});

client.login(process.env.DISCORD_TOKEN);
```

## `package.json`

```json
{
  "name": "discord-voice-hub-worker",
  "type": "module",
  "scripts": { "start": "node worker.js" },
  "dependencies": { "discord.js": "^14.16.0" }
}
```

## Dockerfile (optionnel, pour Railway/Fly)

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
CMD ["node", "worker.js"]
```

## Activation côté Discord Developer Portal

Dans **Bot → Privileged Gateway Intents**, activez :

- ✅ **Server Members Intent**
- ✅ **Presence Intent** (facultatif)

Le `GuildVoiceStates` n'est **pas** un intent privilégié — rien à cocher pour lui.

## Test

1. Configurez le Hub depuis l'admin (salon hub + catégorie + activer)
2. Copiez le **secret** et le **guild ID** dans la variable `HUB_SECRETS` du worker
3. Démarrez le worker (`npm start`)
4. Rejoignez le salon "Hub" sur Discord → un nouveau salon vocal doit apparaître et vous y être déplacé
5. Quittez-le → il doit se supprimer tout seul s'il est vide
