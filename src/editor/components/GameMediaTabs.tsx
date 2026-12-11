/**
 * Two Game settings tabs: Sounds (the creator's recordings in place of the
 * game's sounds) and Looks (own sprites or sprite sheets for enemies,
 * weapons in hand and objects).
 */
import { Pause, Play } from 'lucide-react';
import { GAME_SOUNDS, LOOKS, pickAnimation, type LookInfo, type SoundId } from '../../project/media';
import { thingInfo } from '../../project/things';
import type { AssetMeta, GameSettings, ThingType } from '../../project/types';
import { WEAPON_FRAMES } from '../../assets/builtin';
import type { HandSettings } from '../../project/hands';
import { useHandPicture } from '../handPictures';
import { store, useEditor } from '../store';
import { EnvironmentalAudio } from './EnvAudioPanel';
import { ArtThumb } from './ArtThumb';
import { SpriteThumb } from './SpriteThumb';

function ListenButton({ id, onClick, testId, tip }: { id: string; onClick: () => void; testId: string; tip: string }) {
  const playing = useEditor((s) => s.previewing === id);
  return (
    <button className={`icon-btn${playing ? ' on' : ''}`} aria-label={tip} data-tip={tip} data-testid={testId} onClick={onClick}>
      {playing ? <Pause size={13} /> : <Play size={13} />}
    </button>
  );
}

const groupsOf = <T extends { group: string }>(list: readonly T[]) =>
  [...new Set(list.map((x) => x.group))].map((g) => [g, list.filter((x) => x.group === g)] as const);

export function SoundsTab({ settings }: { settings: GameSettings }) {
  const assets = useEditor((s) => s.project?.assets);
  const sounds = (assets ?? []).filter((a) => a.kind === 'sound' || a.kind === 'music');
  return (
    <div className="gs-body" data-testid="gs-sounds">
      <p className="muted">
        Use your own sounds in place of the game&rsquo;s. Import or record them in Files / Creation Studio first. Sounds made by enemies and explosions come from where they
        happen: quieter far away, and from the left or right.
      </p>
      <EnvironmentalAudio settings={settings} />
      {sounds.length === 0 && <p className="panel-note warn">You have no sounds yet. Open the Files / Creation Studio tab and press Import sounds or Record.</p>}
      {groupsOf(GAME_SOUNDS).map(([group, list]) => (
        <section key={group} className="gs-media-group">
          <h4>{group}</h4>
          {list.map((s) => {
            const own = settings.sounds[s.id] ?? '';
            const ownOk = !own || sounds.some((a) => a.id === own);
            return (
              <div key={s.id} className="gs-media-row" data-testid={`gs-sound-row-${s.id}`}>
                <span className="gs-media-name">{s.name}</span>
                <ListenButton
                  id={`game:${s.id}`}
                  onClick={() => store.previewGameSound(s.id)}
                  testId={`gs-sound-play-${s.id}`}
                  tip="Listen to the game's sound"
                />
                <select
                  className="select"
                  value={ownOk ? own : ''}
                  data-testid={`gs-sound-${s.id}`}
                  aria-label={`Sound for ${s.name}`}
                  onChange={(e) => store.setGameSound(s.id as SoundId, e.target.value || null)}
                >
                  <option value="">The game&rsquo;s own</option>
                  {sounds.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                {own && ownOk ? (
                  <ListenButton id={own} onClick={() => store.previewSound(own)} testId={`gs-sound-own-${s.id}`} tip="Listen to your sound" />
                ) : (
                  <span className="icon-btn-space" />
                )}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}

/** The built-in picture of something a look replaces (a weapon in hand with the project's hands). */
function BuiltinLook({ look, hands }: { look: LookInfo; hands: HandSettings }) {
  if (look.id.startsWith('hand_')) {
    const frame = WEAPON_FRAMES[look.id.slice(5) as keyof typeof WEAPON_FRAMES]?.idle;
    return frame ? <HandLook url={frame.url} hands={hands} /> : null;
  }
  return <SpriteThumb id={thingInfo(look.id as ThingType).sprite} size={32} />;
}

function HandLook({ url, hands }: { url: string; hands: HandSettings }) {
  return <img className="gs-look-hand" src={useHandPicture(url, hands)} alt="" />;
}

function lookNote(look: LookInfo, a: AssetMeta | undefined): string {
  if (!a) return '';
  if (!a.sheet) return 'One picture for everything';
  const used = look.animations.filter((n) => a.sheet!.animations.some((x) => x.name === n));
  const first = pickAnimation(a.sheet, look.animations)?.name ?? '';
  if (used.length === look.animations.length) return `Uses ${used.join(', ')}`;
  if (!used.length) return `No ${look.animations.join(' or ')} animation: plays "${first}"`;
  return `Uses ${used.join(', ')}; the rest play "${first}"`;
}

export function LooksTab({ settings }: { settings: GameSettings }) {
  const assets = useEditor((s) => s.project?.assets);
  const sprites = (assets ?? []).filter((a) => a.kind === 'sprite');
  return (
    <div className="gs-body" data-testid="gs-looks">
      <p className="muted">
        Use your own sprites or sprite sheets instead of the built-in pictures. Sprite sheet animations are used by name: enemies use <b>walk</b>, <b>attack</b>
        , <b>pain</b> and <b>death</b>; weapons in the player&rsquo;s hands use <b>idle</b> and <b>fire</b>; objects use <b>idle</b>. Your pictures look the
        same from every side.
      </p>
      {sprites.length === 0 && <p className="panel-note warn">You have no sprites yet. Draw one, import a picture or a sprite sheet in Files / Creation Studio first.</p>}
      {groupsOf(LOOKS).map(([group, list]) => (
        <section key={group} className="gs-media-group">
          <h4>{group}</h4>
          {list.map((l) => {
            const own = settings.looks[l.id] ?? '';
            const asset = sprites.find((a) => a.id === own);
            return (
              <div key={l.id} className="gs-media-row" data-testid={`gs-look-row-${l.id}`}>
                <span className="gs-look-thumb">
                  <BuiltinLook look={l} hands={settings.hands} />
                </span>
                <span className="gs-media-name">{l.name}</span>
                <select
                  className="select"
                  value={asset ? own : ''}
                  data-testid={`gs-look-${l.id}`}
                  aria-label={`Look of ${l.name}`}
                  onChange={(e) => store.setLook(l.id, e.target.value || null)}
                >
                  <option value="">Built-in</option>
                  {sprites.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {a.sheet ? ' (sprite sheet)' : ''}
                    </option>
                  ))}
                </select>
                <span className="gs-look-thumb deco-thumb">{asset && <ArtThumb id={asset.id} size={32} />}</span>
                <span className="gs-look-note">{lookNote(l, asset)}</span>
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
