import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// ── Session validation ──
async function hashTokenSHA256(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function validateUser(supabase: ReturnType<typeof createClient>, token: string | null) {
  if (!token) return null;
  const tokenHash = await hashTokenSHA256(token);
  const { data: session } = await supabase
    .from("session_tokens")
    .select("user_id, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (!session || new Date(session.expires_at) < new Date()) return null;
  const { data: user } = await supabase
    .from("app_users")
    .select("id, username, grade")
    .eq("id", session.user_id)
    .maybeSingle();
  return user || null;
}

// ── AES-GCM encryption ──
async function getKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("AES_ENCRYPTION_KEY")!;
  const keyBytes = new TextEncoder().encode(raw.slice(0, 32).padEnd(32, "0"));
  return crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function encrypt(text: string): Promise<string> {
  const key = await getKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(text);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
  const combined = new Uint8Array(iv.length + new Uint8Array(cipher).length);
  combined.set(iv);
  combined.set(new Uint8Array(cipher), iv.length);
  return btoa(String.fromCharCode(...combined));
}

async function decrypt(encoded: string): Promise<string> {
  const key = await getKey();
  const combined = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  const iv = combined.slice(0, 12);
  const data = combined.slice(12);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, data);
  return new TextDecoder().decode(plain);
}

// ── BlockCypher API helpers for Litecoin ──
const BC_BASE = "https://api.blockcypher.com/v1/ltc/main";

async function generateLitecoinKeypair(): Promise<{ privateKeyHex: string; address: string }> {
  const resp = await fetch(`${BC_BASE}/addrs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  if (!resp.ok) throw new Error("Failed to generate Litecoin address");
  const data = await resp.json();
  return { privateKeyHex: data.private, address: data.address };
}

async function getBalance(address: string): Promise<{ balance: number; unconfirmed_balance: number }> {
  const resp = await fetch(`${BC_BASE}/addrs/${address}/balance`);
  if (!resp.ok) return { balance: 0, unconfirmed_balance: 0 };
  const data = await resp.json();
  return { balance: data.balance || 0, unconfirmed_balance: data.unconfirmed_balance || 0 };
}

async function getTransactions(address: string): Promise<unknown[]> {
  const resp = await fetch(`${BC_BASE}/addrs/${address}/full?limit=20`);
  if (!resp.ok) return [];
  const data = await resp.json();
  return (data.txs || []).map((tx: Record<string, unknown>) => ({
    hash: tx.hash,
    confirmed: tx.confirmed,
    received: tx.received,
    total: tx.total,
    fees: tx.fees,
    inputs: (tx.inputs as Record<string, unknown>[])?.map((i: Record<string, unknown>) => ({
      addresses: i.addresses,
      output_value: i.output_value,
    })),
    outputs: (tx.outputs as Record<string, unknown>[])?.map((o: Record<string, unknown>) => ({
      addresses: o.addresses,
      value: o.value,
    })),
  }));
}

async function sendLtc(
  privateKeyHex: string,
  fromAddress: string,
  toAddress: string,
  amountLitoshis: number
): Promise<{ success: boolean; tx_hash?: string; error?: string }> {
  const newTxResp = await fetch(`${BC_BASE}/txs/new`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      inputs: [{ addresses: [fromAddress] }],
      outputs: [{ addresses: [toAddress], value: amountLitoshis }],
    }),
  });
  if (!newTxResp.ok) {
    const errData = await newTxResp.json().catch(() => ({}));
    return { success: false, error: (errData as Record<string, string>).error || "Failed to create transaction" };
  }
  const txSkeleton = await newTxResp.json();
  if (!txSkeleton.tosign || txSkeleton.tosign.length === 0) {
    return { success: false, error: txSkeleton.errors?.[0]?.error || "No data to sign" };
  }
  const sendResp = await fetch(`${BC_BASE}/txs/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...txSkeleton, private: privateKeyHex }),
  });
  if (!sendResp.ok) {
    const errData = await sendResp.json().catch(() => ({}));
    return { success: false, error: (errData as Record<string, string>).error || "Failed to send transaction" };
  }
  const result = await sendResp.json();
  return { success: true, tx_hash: result.tx?.hash };
}

// ── Main handler ──
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const body = await req.json();
    const { action, session_token } = body;

    const user = await validateUser(supabase, session_token);
    if (!user) {
      return new Response(JSON.stringify({ success: false, error: "Non authentifié" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── CREATE WALLET ──
    if (action === "create_wallet") {
      const { data: existing } = await supabase
        .from("wallets")
        .select("id, ltc_address")
        .eq("user_id", user.id)
        .maybeSingle();

      if (existing?.ltc_address) {
        return new Response(JSON.stringify({ success: false, error: "Wallet LTC déjà créé" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const keypair = await generateLitecoinKeypair();
      const encryptedKey = await encrypt(keypair.privateKeyHex);

      if (existing) {
        // Row exists (BTC wallet created), update with LTC
        const { error: updateErr } = await supabase
          .from("wallets")
          .update({ ltc_address: keypair.address, encrypted_private_key_ltc: encryptedKey })
          .eq("user_id", user.id);
        if (updateErr) {
          return new Response(JSON.stringify({ success: false, error: "Erreur lors de la création" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      } else {
        // No wallet row yet, create with LTC + dummy BTC fields
        const { error: insertErr } = await supabase.from("wallets").insert({
          user_id: user.id,
          btc_address: "",
          encrypted_private_key: "",
          ltc_address: keypair.address,
          encrypted_private_key_ltc: encryptedKey,
        });
        if (insertErr) {
          return new Response(JSON.stringify({ success: false, error: "Erreur lors de la création" }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      return new Response(
        JSON.stringify({ success: true, address: keypair.address }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── GET WALLET ──
    if (action === "get_wallet") {
      const { data: wallet } = await supabase
        .from("wallets")
        .select("id, ltc_address, created_at")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!wallet || !wallet.ltc_address) {
        return new Response(
          JSON.stringify({ success: true, wallet: null }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const balanceData = await getBalance(wallet.ltc_address);

      return new Response(
        JSON.stringify({
          success: true,
          wallet: {
            address: wallet.ltc_address,
            created_at: wallet.created_at,
            balance_litoshis: balanceData.balance,
            unconfirmed_litoshis: balanceData.unconfirmed_balance,
          },
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── GET TRANSACTIONS ──
    if (action === "get_transactions") {
      const { data: wallet } = await supabase
        .from("wallets")
        .select("ltc_address")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!wallet?.ltc_address) {
        return new Response(
          JSON.stringify({ success: false, error: "Aucun wallet LTC trouvé" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const txs = await getTransactions(wallet.ltc_address);
      return new Response(
        JSON.stringify({ success: true, transactions: txs, address: wallet.ltc_address }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── SEND LTC ──
    if (action === "send_ltc") {
      const { to_address, amount_litoshis } = body;

      if (!to_address || typeof to_address !== "string" || to_address.length < 26 || to_address.length > 62) {
        return new Response(
          JSON.stringify({ success: false, error: "Adresse Litecoin invalide" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (!amount_litoshis || typeof amount_litoshis !== "number" || amount_litoshis < 10000) {
        return new Response(
          JSON.stringify({ success: false, error: "Montant invalide (minimum 10000 litoshis)" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: wallet } = await supabase
        .from("wallets")
        .select("ltc_address, encrypted_private_key_ltc")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!wallet?.ltc_address) {
        return new Response(
          JSON.stringify({ success: false, error: "Aucun wallet LTC trouvé" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const privateKeyHex = await decrypt(wallet.encrypted_private_key_ltc);
      const result = await sendLtc(privateKeyHex, wallet.ltc_address, to_address, amount_litoshis);

      return new Response(JSON.stringify(result), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── CONVERT LTC TO EUR ──
    if (action === "convert_to_eur") {
      const { amount_litoshis } = body;

      if (!amount_litoshis || typeof amount_litoshis !== "number" || amount_litoshis < 10000) {
        return new Response(
          JSON.stringify({ success: false, error: "Montant invalide (minimum 10000 litoshis)" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: userWallet } = await supabase
        .from("wallets")
        .select("ltc_address, encrypted_private_key_ltc")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!userWallet?.ltc_address) {
        return new Response(
          JSON.stringify({ success: false, error: "Aucun wallet LTC trouvé" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: adminUser } = await supabase
        .from("app_users")
        .select("id")
        .eq("grade", "Admin")
        .limit(1)
        .maybeSingle();

      if (!adminUser) {
        return new Response(
          JSON.stringify({ success: false, error: "Wallet admin introuvable" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: adminWallet } = await supabase
        .from("wallets")
        .select("ltc_address")
        .eq("user_id", adminUser.id)
        .maybeSingle();

      if (!adminWallet?.ltc_address) {
        return new Response(
          JSON.stringify({ success: false, error: "Le wallet LTC admin n'est pas encore créé" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const priceResp = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=litecoin&vs_currencies=eur");
      const priceData = priceResp.ok ? await priceResp.json() : null;
      const eurRate = priceData?.litecoin?.eur;

      if (!eurRate || eurRate <= 0) {
        return new Response(
          JSON.stringify({ success: false, error: "Impossible de récupérer le prix LTC/EUR" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const ltcAmount = amount_litoshis / 1e8;
      const eurAmount = ltcAmount * eurRate;

      const privateKeyHex = await decrypt(userWallet.encrypted_private_key_ltc);
      const sendResult = await sendLtc(privateKeyHex, userWallet.ltc_address, adminWallet.ltc_address, amount_litoshis);

      if (!sendResult.success) {
        return new Response(
          JSON.stringify({ success: false, error: sendResult.error || "Échec de la transaction" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Wait for at least 1 blockchain confirmation before crediting EUR
      const txHash = sendResult.tx_hash;
      let confirmed = false;
      const maxAttempts = 30; // ~5 minutes (10s intervals)
      for (let i = 0; i < maxAttempts; i++) {
        const txResp = await fetch(`${BC_BASE}/txs/${txHash}`);
        if (txResp.ok) {
          const txData = await txResp.json();
          if (txData.confirmations && txData.confirmations >= 1) {
            confirmed = true;
            break;
          }
        }
        await new Promise((r) => setTimeout(r, 10000)); // wait 10s
      }

      if (!confirmed) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "Transaction envoyée mais pas encore confirmée. Le solde sera crédité après confirmation.",
            tx_hash: txHash,
            pending: true,
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Credit user's EUR balance after confirmation
      const { data: currentUser } = await supabase
        .from("app_users")
        .select("balance_eur")
        .eq("id", user.id)
        .maybeSingle();

      const newBalance = (currentUser?.balance_eur || 0) + eurAmount;

      await supabase
        .from("app_users")
        .update({ balance_eur: newBalance })
        .eq("id", user.id);

      return new Response(
        JSON.stringify({
          success: true,
          eur_credited: Math.round(eurAmount * 100) / 100,
          new_balance_eur: Math.round(newBalance * 100) / 100,
          tx_hash: txHash,
          rate_used: eurRate,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── GET PRIVATE KEY (for backup) ──
    if (action === "get_private_key") {
      const { data: wallet } = await supabase
        .from("wallets")
        .select("encrypted_private_key_ltc")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!wallet?.encrypted_private_key_ltc) {
        return new Response(
          JSON.stringify({ success: false, error: "Aucun wallet LTC trouvé" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const privateKeyHex = await decrypt(wallet.encrypted_private_key_ltc);
      return new Response(
        JSON.stringify({ success: true, private_key: privateKeyHex }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── GET LTC PRICE ──
    if (action === "get_price") {
      const resp = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=litecoin&vs_currencies=usd,eur");
      const data = resp.ok ? await resp.json() : { litecoin: { usd: 0, eur: 0 } };
      return new Response(
        JSON.stringify({ success: true, price: data.litecoin }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(JSON.stringify({ success: false, error: "Action inconnue" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("ltc-wallet-api error:", err);
    return new Response(JSON.stringify({ success: false, error: "Erreur interne" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
