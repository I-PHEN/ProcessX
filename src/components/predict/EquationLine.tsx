import { C } from '@/lib/design/tokens';

/** An equation with the one term that drove the change picked out. */
export function EquationLine({ text, highlight }: { text: string; highlight: string }) {
  const at = text.indexOf(highlight);
  const [pre, post] = at < 0 ? [text, ''] : [text.slice(0, at), text.slice(at + highlight.length)];
  return (
    <p className="rounded-xl px-3 py-2.5 text-center font-mono text-[14px]" style={{ backgroundColor: C.bgBase, color: C.textPrimary }}>
      {pre}
      {at >= 0 && (
        <mark className="rounded px-1" style={{ backgroundColor: C.accentPrimary, color: C.bgBase }}>
          {highlight}
        </mark>
      )}
      {post}
    </p>
  );
}
