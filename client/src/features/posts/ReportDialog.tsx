import { useMutation } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api, getErrorMessage } from '@/lib/api';
import type { ReportReason, ReportTarget } from '@/lib/types';
import { cn } from '@/lib/utils';

const REASONS: { value: ReportReason; label: string; hint: string }[] = [
  { value: 'spam', label: 'Spam', hint: 'Ads, scams or repeated unwanted posts' },
  { value: 'harassment', label: 'Harassment', hint: 'Targeting or bullying someone' },
  { value: 'hate_speech', label: 'Hate speech', hint: 'Attacks people for who they are' },
  { value: 'violence', label: 'Violence or threats', hint: 'Threatening or encouraging harm' },
  { value: 'nudity', label: 'Nudity or sexual content', hint: 'Explicit material' },
  { value: 'misinformation', label: 'Misinformation', hint: 'Deliberately false or misleading' },
  { value: 'impersonation', label: 'Impersonation', hint: 'Pretending to be someone else' },
  { value: 'self_harm', label: 'Self-harm', hint: 'Content about hurting oneself' },
  { value: 'other', label: 'Something else', hint: 'Tell us more below' },
];

interface ReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetType: ReportTarget;
  target: string;
  /** Plain-words name of what is being reported: "post", "comment", "account". */
  noun: string;
}

export function ReportDialog({ open, onOpenChange, targetType, target, noun }: ReportDialogProps) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');

  const report = useMutation({
    mutationFn: () => api.post('/reports', { targetType, target, reason, ...(details.trim() ? { details: details.trim() } : {}) }),
    onSuccess: () => {
      toast.success('Report sent', { description: 'Thanks. Our moderators will take a look.' });
      onOpenChange(false);
      setReason(null);
      setDetails('');
    },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't send your report.")),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Report this {noun}</DialogTitle>
          <DialogDescription>What's wrong? Reports are private. The author isn't told who sent one.</DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label="Reason" className="grid max-h-[40dvh] gap-1 overflow-y-auto pr-1">
          {REASONS.map((r) => (
            <button
              key={r.value}
              type="button"
              role="radio"
              aria-checked={reason === r.value}
              onClick={() => setReason(r.value)}
              className={cn(
                'flex flex-col rounded-lg border px-3.5 py-2.5 text-left transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40',
                reason === r.value ? 'border-primary bg-primary/10' : 'hover:bg-accent/60',
              )}
            >
              <span className="text-[15px] font-medium">{r.label}</span>
              <span className="text-[13px] text-muted-foreground">{r.hint}</span>
            </button>
          ))}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="report-details">Details (optional)</Label>
          <Textarea id="report-details" value={details} onChange={(e) => setDetails(e.target.value.slice(0, 500))} placeholder="Anything that helps us understand" className="min-h-20" />
        </div>
        <Button variant="ink" disabled={!reason || report.isPending} onClick={() => report.mutate()}>
          {report.isPending && <Loader2 className="animate-spin" />} Send report
        </Button>
      </DialogContent>
    </Dialog>
  );
}
