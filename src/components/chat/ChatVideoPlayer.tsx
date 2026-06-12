import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import CachedVideo from "@/components/CachedVideo";

interface Props {
  src: string;
  /** Optional: long-press handlers from the parent message bubble. We attach
   *  them on the wrapper but DO NOT call stopPropagation, so long-press
   *  (Répondre / Réagir / Supprimer) still fires on top of the video. */
  onLongPressTouchStart?: (e: React.TouchEvent) => void;
  onLongPressTouchEnd?: () => void;
}

/**
 * Chat video player:
 *  - Shows a first-frame poster instead of a black preview.
 *  - Custom play overlay button so tapping it reliably starts playback
 *    (some mobile browsers ignore taps that land between native controls).
 *  - Native <video controls> appear only once playback has started.
 *  - Never calls stopPropagation, so the bubble's long-press menu still works.
 */
const ChatVideoPlayer = ({ src, onLongPressTouchStart, onLongPressTouchEnd }: Props) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    // Reset when the URL changes (e.g. optimistic blob -> real URL).
    setStarted(false);
  }, [src]);

  const play = async () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      await v.play();
      setStarted(true);
    } catch {
      // Most likely autoplay/gesture issue — keep overlay visible so the user
      // can tap again. Some iOS versions need a second tap.
      setStarted(false);
    }
  };

  return (
    <div
      className="relative inline-block max-w-full overflow-hidden rounded-lg bg-black/40"
      onTouchStart={onLongPressTouchStart}
      onTouchEnd={onLongPressTouchEnd}
      onTouchCancel={onLongPressTouchEnd}
    >
      <CachedVideo
        ref={videoRef}
        src={src}
        controls={started}
        playsInline
        preload="metadata"
        className="block max-w-full max-h-60 rounded-lg"
        onPlay={() => setStarted(true)}
        onPause={() => { /* keep controls visible after first play */ }}
      />
      {!started && (
        <button
          type="button"
          aria-label="Lire la vidéo"
          onClick={(e) => { e.stopPropagation(); void play(); }}
          className="absolute inset-0 flex items-center justify-center bg-black/20 transition-colors hover:bg-black/30"
        >
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg">
            <Play className="ml-0.5 h-6 w-6" />
          </span>
        </button>
      )}
    </div>
  );
};

export default ChatVideoPlayer;
