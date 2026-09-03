import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Check, Copy, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

export interface TelegramCredentials {
  username: string;
  password: string;
  seed_phrase: string;
}

interface Props {
  credentials: TelegramCredentials | null;
  onClose: () => void;
}

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    try {
      const el = document.createElement("textarea");
      el.value = value;
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(el);
      return ok;
    } catch {
      return false;
    }
  }
}

function CredentialField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="space-y-1.5">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="flex items-start gap-2">
        <p className="flex-1 rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-sm break-words select-all">
          {value}
        </p>
        <Button
          type="button"
          size="icon"
          variant="outline"
          aria-label={`Copier ${label}`}
          onClick={async () => {
            const ok = await copyText(value);
            if (!ok) {
              toast.error("Copie impossible, sélectionnez le texte manuellement");
              return;
            }
            setCopied(true);
            toast.success(`${label} copié`);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? <Check className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4" />}
        </Button>
      </div>
    </div>
  );
}

const TelegramSignupCredentialsDialog = ({ credentials, onClose }: Props) => {
  const [confirmed, setConfirmed] = useState(false);

  if (!credentials) return null;

  return (
    <Dialog open onOpenChange={(open) => { if (!open && confirmed) onClose(); }}>
      <DialogContent
        className="max-w-md"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
        showCloseButton={false}
      >
        <DialogHeader>
          <DialogTitle>Compte créé avec Telegram</DialogTitle>
          <DialogDescription>
            Conservez ces informations : elles ne seront plus affichées.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <CredentialField label="Pseudo" value={credentials.username} />
          <CredentialField label="Mot de passe" value={credentials.password} />
          <CredentialField label="Phrase de sécurité" value={credentials.seed_phrase} />

          <div className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-muted-foreground">
            <ShieldAlert className="h-4 w-4 shrink-0 text-destructive" />
            <span>
              La phrase de sécurité permet de récupérer votre compte. Ne la partagez avec personne.
            </span>
          </div>

          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-primary"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            <span>J'ai enregistré mon pseudo, mon mot de passe et ma phrase de sécurité.</span>
          </label>

          <Button type="button" className="w-full" disabled={!confirmed} onClick={onClose}>
            Continuer
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default TelegramSignupCredentialsDialog;
