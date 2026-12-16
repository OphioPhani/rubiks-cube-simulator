import { useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';

const DISCORD_ID = 'funnyvalentine1866';
const COPY_FEEDBACK_MS = 1800;

interface SocialLink {
  label: string;
  href: string;
  icon: 'linkedin' | 'github' | 'instagram';
}

const SOCIAL_LINKS: readonly SocialLink[] = [
  {
    label: 'LinkedIn',
    href: 'https://www.linkedin.com/in/ganji-phani-chandra-730809380/',
    icon: 'linkedin',
  },
  {
    label: 'GitHub',
    href: 'https://github.com/OphioPhani',
    icon: 'github',
  },
  {
    label: 'Instagram',
    href: 'https://www.instagram.com/2h4ni_/',
    icon: 'instagram',
  },
];

function SocialIcon({ kind }: { kind: SocialLink['icon'] | 'discord' }) {
  switch (kind) {
    case 'linkedin':
      return (
        <svg
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="currentColor"
          aria-hidden="true"
          className="shrink-0"
        >
          <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
        </svg>
      );
    case 'github':
      return (
        <svg
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="currentColor"
          aria-hidden="true"
          className="shrink-0"
        >
          <path d="M12 2A10 10 0 0 0 2 12c0 4.42 2.87 8.17 6.84 9.5.5.08.66-.23.66-.5v-1.69c-2.77.6-3.36-1.34-3.36-1.34-.46-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.87 1.52 2.34 1.07 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.92 0-1.11.38-2 1.03-2.71-.1-.25-.45-1.29.1-2.64 0 0 .84-.27 2.75 1.02.79-.22 1.65-.33 2.5-.33.85 0 1.71.11 2.5.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.35.2 2.39.1 2.64.65.71 1.03 1.6 1.03 2.71 0 3.82-2.34 4.66-4.57 4.91.36.31.69.92.69 1.85V21c0 .27.16.59.67.5C19.14 20.16 22 16.42 22 12A10 10 0 0 0 12 2z" />
        </svg>
      );
    case 'instagram':
      return (
        <svg
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
          <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
          <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
        </svg>
      );
    case 'discord':
      return (
        <svg
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="currentColor"
          aria-hidden="true"
          className="shrink-0"
        >
          <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
        </svg>
      );
  }
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand below
    }
  }

  if (typeof document === 'undefined') {
    return false;
  }

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  document.body.appendChild(textarea);
  textarea.select();

  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return copied;
}

export function AuthorCredits() {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const handleCopyDiscord = async () => {
    const ok = await copyTextToClipboard(DISCORD_ID);
    if (!ok) return;

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    setCopied(true);
    timerRef.current = window.setTimeout(() => {
      setCopied(false);
      timerRef.current = null;
    }, COPY_FEEDBACK_MS);
  };

  return (
    <div className="bg-codec-panel/60" data-testid="author-credits">
      <div className="mx-auto flex max-w-[1320px] flex-col items-start justify-between gap-2.5 px-3 py-2.5 sm:px-4 md:flex-row md:items-center">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[10px] tracking-[0.22em] text-codec-green/65 uppercase">
            ▚ Made by
          </span>
          <span className="text-xs sm:text-[13px] font-bold tracking-[0.16em] text-codec-bright phosphor uppercase">
            Ganji Phani Chandra
          </span>
        </div>

        <nav
          aria-label="Author social links and contact"
          className="flex flex-wrap items-center gap-2"
        >
          {SOCIAL_LINKS.map((link) => (
            <a
              key={link.label}
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              className="codec-btn inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] sm:text-[11px] tracking-[0.14em] no-underline"
            >
              <SocialIcon kind={link.icon} />
              <span>{link.label}</span>
              <ExternalLink size={11} className="shrink-0 opacity-65" aria-hidden="true" />
            </a>
          ))}

          <button
            type="button"
            onClick={() => {
              void handleCopyDiscord();
            }}
            data-testid="discord-copy-btn"
            aria-label={`Copy Discord ID ${DISCORD_ID}`}
            title={`Copy Discord ID: ${DISCORD_ID}`}
            className="codec-btn inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] sm:text-[11px] tracking-[0.14em]"
          >
            <SocialIcon kind="discord" />
            <span className="opacity-75">DISCORD</span>
            <span className="opacity-50" aria-hidden="true">
              //
            </span>
            <span className="normal-case tracking-[0.04em]">{DISCORD_ID}</span>
            {copied ? (
              <>
                <Check size={12} className="shrink-0" aria-hidden="true" />
                <span className="text-[9px] font-bold tracking-[0.18em]">COPIED</span>
              </>
            ) : (
              <Copy size={11} className="shrink-0 opacity-65" aria-hidden="true" />
            )}
          </button>

          <span className="sr-only" aria-live="polite">
            {copied ? `Copied Discord ID ${DISCORD_ID} to clipboard` : ''}
          </span>
        </nav>
      </div>
    </div>
  );
}
