import Sheet from './Sheet';
import type { ShareGroup, ShareRowId } from './shareModel';

interface Props {
  open: boolean;
  title: string;
  groups: ShareGroup[];
  onClose: () => void;
  onRow: (id: ShareRowId) => void;
}

/** The one Share sheet (FAMILY-DESIGN §3). Each row says what it is for in one line. */
export default function ShareSheet({ open, title, groups, onClose, onRow }: Props) {
  return (
    <Sheet open={open} title={title} onClose={onClose}>
      {groups.length === 0 && <p className="sheet__empty">Open a file to share it.</p>}
      {groups.map((g) => {
        if (g.id === 'main') {
          // One filled button (the family's main output); what follows it is outlined.
          return g.rows.map((r) => (
            <button key={r.id} type="button" className={r.id === 'pro' ? 'share-main' : 'share-main share-main--second'} data-share={r.id} onClick={() => onRow(r.id)}>
              <span className="share-row__label">{r.label}</span>
              <span className="share-row__hint">{r.hint}</span>
            </button>
          ));
        }
        const rows = (
          <div className="share-rows">
            {g.rows.map((r) => (
              <button key={r.id} type="button" className="share-row" data-share={r.id} onClick={() => onRow(r.id)}>
                <span className="share-row__label">{r.label}</span>
                <span className="share-row__hint">{r.hint}</span>
              </button>
            ))}
          </div>
        );
        return g.folded ? (
          <details key={g.id} className="share-group share-group--folded">
            <summary className="share-group__title">{g.title}</summary>
            {rows}
          </details>
        ) : (
          <section key={g.id} className="share-group" aria-label={g.title}>
            <h3 className="share-group__title">{g.title}</h3>
            {rows}
          </section>
        );
      })}
    </Sheet>
  );
}
