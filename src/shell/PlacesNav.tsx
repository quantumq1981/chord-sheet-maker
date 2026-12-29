import Icon from './Icon';
import { availablePlaces, type PlaceId } from './places';

interface Props {
  current: PlaceId;
  /** Chart needs a loaded file. */
  chartReady: boolean;
  onGo: (place: PlaceId) => void;
}

/** Bottom bar below 1024 px, left rail at 1024 px and up (CSS). */
export default function PlacesNav({ current, chartReady, onGo }: Props) {
  return (
    <nav className="places-nav bmp-nav" aria-label="Places">
      {availablePlaces().map((p) => {
        const disabled = p.id === 'chart' && !chartReady;
        return (
          <button
            key={p.id}
            type="button"
            className="places-nav__item"
            aria-current={current === p.id ? 'page' : undefined}
            disabled={disabled}
            title={disabled ? 'Open a file first' : undefined}
            onClick={() => onGo(p.id)}
          >
            <Icon name={p.icon} size={22} />
            <span>{p.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
