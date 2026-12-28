import { useGameStore } from '../store/gameStore.ts';
import type { VisualStyle } from '../render/assets.ts';

const STYLE_OPTIONS: ReadonlyArray<{ id: VisualStyle; label: string }> = [
  { id: 'pixel', label: 'Пиксель' },
  { id: 'manhwa', label: 'Манхва' },
  { id: 'dark-fantasy', label: 'Дарк фэнтези' },
];

export function StyleSwitcher({ placement = 'title' }: { placement?: 'title' | 'game' }) {
  const visualStyle = useGameStore((s) => s.visualStyle);
  const setVisualStyle = useGameStore((s) => s.setVisualStyle);

  const posStyle: React.CSSProperties =
    placement === 'title'
      ? { position: 'fixed', top: 14, right: 16, zIndex: 48 }
      : { position: 'fixed', bottom: 96, right: 14, zIndex: 45 };

  return (
    <div
      className="style-switcher font-ui"
      role="group"
      aria-label="Выбор визуального стиля"
      style={posStyle}
    >
      <span className="style-switcher-label" aria-hidden="true">
        <span className="style-switcher-dot" />
        СТИЛЬ
      </span>
      <div className="style-switcher-pills">
        {STYLE_OPTIONS.map((opt) => {
          const active = visualStyle === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              data-testid={`style-btn-${opt.id}`}
              aria-pressed={active}
              onClick={() => void setVisualStyle(opt.id)}
              className={`style-switcher-btn ${active ? 'style-switcher-btn-active' : ''}`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
