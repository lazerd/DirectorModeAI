'use client';

/**
 * Share tab → "Email players" (Darrin 12/10/26). The event reminder, sent from
 * ClubMode, with the game-day link (court assignments + standings). The director
 * writes a note, fills in any missing emails, previews, sends a test to themself,
 * then sends to everyone.
 */
import { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { Mail, Eye, Send } from "lucide-react";

type Recipient = { player_id: string; name: string; email: string };

export default function EmailPlayersCard({ eventId }: { eventId: string }) {
  const { toast } = useToast();
  const [loaded, setLoaded] = useState(false);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [subject, setSubject] = useState("");
  const [note, setNote] = useState("");
  const [fromName, setFromName] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "preview" | "test" | "send">(null);
  const [confirm, setConfirm] = useState(false);
  const [showList, setShowList] = useState(false);

  const load = async () => {
    const r = await fetch(`/api/events/${eventId}/email-players`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return;
    setRecipients(j.recipients ?? []);
    setSubject(j.subject ?? "");
    setNote(j.note ?? "");
    setFromName(j.from_name ?? null);
    setLoaded(true);
  };
  useEffect(() => { load(); }, [eventId]); // eslint-disable-line react-hooks/exhaustive-deps

  const withEmail = recipients.filter((r) => r.email.trim()).length;
  const missing = recipients.length - withEmail;

  const call = async (mode: "preview" | "test" | "send") => {
    setBusy(mode);
    try {
      const emails = Object.fromEntries(recipients.map((r) => [r.player_id, r.email]));
      const r = await fetch(`/api/events/${eventId}/email-players`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, subject, note, emails }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Something went wrong.");
      if (mode === "preview") setPreview(j.html);
      if (mode === "test") {
        if (j.sent) toast({ title: "Test sent", description: `Check ${j.to}.` });
        else throw new Error(j.error || "The test didn't send.");
      }
      if (mode === "send") {
        const failed = (j.failed ?? []) as { name: string; why: string }[];
        toast({
          title: `Sent to ${j.sent} of ${j.total}`,
          description: [
            j.skipped_no_email ? `${j.skipped_no_email} had no email.` : "",
            failed.length ? `Didn't go: ${failed.map((f) => `${f.name} (${f.why})`).join(", ")}` : "",
          ].filter(Boolean).join(" ") || "Everyone has the game-day link.",
        });
      }
    } catch (e) {
      toast({ title: "Couldn't do that", description: (e as Error).message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  if (!loaded) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Mail className="h-5 w-5" /> Email players</CardTitle>
        <CardDescription>
          Send everyone a reminder with their game-day link, where they see their court and partners each round and live standings.
          {fromName ? ` It comes from ${fromName}, and replies go to you.` : " Replies go to you."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <label className="text-sm font-medium">Subject</label>
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Your note</label>
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={8}
            placeholder={"The plan, what to bring, anything they should know.\nLeave a blank line between paragraphs."}
          />
          <p className="text-xs text-muted-foreground">The date, time and the game-day button are added for you.</p>
        </div>

        <div className="rounded-md border p-3">
          <button type="button" className="text-sm font-medium underline-offset-2 hover:underline" onClick={() => setShowList((s) => !s)}>
            {withEmail} of {recipients.length} players have an email{missing ? ` · ${missing} missing` : ""} {showList ? "▲" : "▼"}
          </button>
          {(showList || missing > 0) && (
            <div className="mt-3 grid gap-2">
              {recipients.map((r, i) => (
                <div key={r.player_id} className="grid grid-cols-[1fr_1.4fr] items-center gap-2">
                  <span className="truncate text-sm">{r.name}</span>
                  <Input
                    type="email"
                    value={r.email}
                    placeholder="email"
                    onChange={(e) => setRecipients((rs) => rs.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => call("preview")} disabled={!!busy}>
            <Eye className="mr-2 h-4 w-4" /> {busy === "preview" ? "Loading…" : "Preview"}
          </Button>
          <Button variant="outline" onClick={() => call("test")} disabled={!!busy}>
            {busy === "test" ? "Sending…" : "Send me a test"}
          </Button>
          <Button onClick={() => setConfirm(true)} disabled={!!busy || withEmail === 0}>
            <Send className="mr-2 h-4 w-4" /> {busy === "send" ? "Sending…" : `Send to ${withEmail} players`}
          </Button>
        </div>

        {preview && (
          <div className="rounded-md border bg-white p-4">
            <p className="mb-2 text-xs text-muted-foreground">Preview: each player sees their own first name.</p>
            <div dangerouslySetInnerHTML={{ __html: preview }} />
          </div>
        )}

        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogContent className="bg-white">
            <AlertDialogHeader>
              <AlertDialogTitle>Send to {withEmail} players?</AlertDialogTitle>
              <AlertDialogDescription>
                Each player gets their own email with the game-day link. This can't be unsent.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => call("send")}>Send</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}
