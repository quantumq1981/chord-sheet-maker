import { useEffect, useRef, type ReactNode } from 'react';
import Icon from './Icon';

interface Props {
  open: boolean;
  title: string;
  onClose: () => void;
  /** 'center' for Share, 'side' for Chart settings (a bottom sheet on phones either way). */
  placement?: 'center' | 'side';
  children: ReactNode;
}

/** A modal sheet on <dialog>: Escape and the backdrop close it, focus returns to the opener. */
export default function Sheet({ open, title, onClose, placement = 'center', children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    } else if (!open && d.open) {
      if (typeof d.close === 'function') d.close();
      else d.removeAttribute('open');
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`sheet sheet--${placement}`}
      aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
    >
      <div className="sheet__body">
        <div className="sheet__head">
          <h2 className="sheet__title">{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
