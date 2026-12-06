/** A built-in sprite (weapon, pickup) shown as crisp pixel art. */
import { getSprite } from '../../assets/builtin';

export function SpriteThumb({ id, size }: { id: string; size: number }) {
  const s = getSprite(id);
  if (!s) return <span className="sprite-thumb missing" style={{ width: size, height: size }} />;
  return <img className="sprite-thumb" src={s.url} width={size} height={size} alt="" draggable={false} />;
}
