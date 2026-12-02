import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

// #tags, @mentions and web links. Everything else is plain text; nothing is ever injected as HTML.
const TOKEN = /(#[\p{L}\p{N}_]{1,50})|(@[A-Za-z0-9_]{3,20})|(https?:\/\/[^\s<>"']+)/gu;

/** Trailing punctuation belongs to the sentence, not the link. */
function splitUrl(raw: string): [string, string] {
  const m = /[.,;:!?)\]]+$/.exec(raw);
  return m ? [raw.slice(0, m.index), m[0]] : [raw, ''];
}

export function PostContent({ text, className }: { text: string; className?: string }) {
  if (!text) return null;
  const nodes: React.ReactNode[] = [];
  let last = 0;

  for (const match of text.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    if (index > last) nodes.push(text.slice(last, index));
    const [token] = match;
    const linkClass = 'text-link hover:underline';

    if (match[1]) {
      nodes.push(<Link key={index} to={`/explore?tag=${encodeURIComponent(token.slice(1).toLowerCase())}`} className={linkClass}>{token}</Link>);
    } else if (match[2]) {
      nodes.push(<Link key={index} to={`/${token.slice(1).toLowerCase()}`} className={linkClass}>{token}</Link>);
    } else {
      const [url, trailing] = splitUrl(token);
      nodes.push(
        <Fragment key={index}>
          <a href={url} target="_blank" rel="noopener noreferrer nofollow ugc" className={cn(linkClass, 'break-all')}>{url.replace(/^https?:\/\//, '').slice(0, 40)}{url.replace(/^https?:\/\//, '').length > 40 ? '…' : ''}</a>
          {trailing}
        </Fragment>,
      );
    }
    last = index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));

  return <p className={cn('text-[15px] leading-relaxed break-words whitespace-pre-wrap', className)}>{nodes}</p>;
}
