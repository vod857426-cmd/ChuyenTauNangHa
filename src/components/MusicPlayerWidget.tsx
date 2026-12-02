import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Disc3,
  ListMusic,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE_OUT_EXPO, NATURAL_SPRING } from '../lib/motion';
import { formatMusicTime, MTP_PLAYLIST, type MtpTrack } from '../lib/mtpPlaylist';
import { matchesSearchQuery } from '../lib/search';

interface YTLoadOptions {
  videoId: string;
  startSeconds?: number;
  suggestedQuality?: 'small' | 'medium' | 'large' | 'hd720' | 'default';
}

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  loadVideoById: (videoIdOrOpts: string | YTLoadOptions) => void;
  cueVideoById?: (videoIdOrOpts: string | YTLoadOptions) => void;
  setPlaybackQuality?: (quality: string) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTGlobal {
  Player: new (
    element: HTMLElement,
    options: {
      height?: string | number;
      width?: string | number;
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onError?: (event: { data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTGlobal> | null = null;

function loadYouTubeIframeApi(): Promise<YTGlobal> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('No window'));
  }
  if (window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTGlobal>((resolve) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      if (window.YT) resolve(window.YT);
    };

    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

function pickRandomIndex(excludeIndex?: number): number {
  if (MTP_PLAYLIST.length <= 1) return 0;
  let idx = Math.floor(Math.random() * MTP_PLAYLIST.length);
  if (excludeIndex !== undefined && idx === excludeIndex) {
    idx = (idx + 1 + Math.floor(Math.random() * (MTP_PLAYLIST.length - 1))) % MTP_PLAYLIST.length;
  }
  return idx;
}

/**
 * Isolated timeline scrubber so live time ticks ONLY re-render this small bar
 * and NEVER cause the 26-track playlist or floating drawer to re-render while playing.
 */
interface TrackTimelineBarProps {
  playerRef: React.RefObject<YTPlayerInstance | null>;
  isReady: boolean;
  isPlaying: boolean;
  isStopped: boolean;
  trackKey: string;
  seekBump: number;
}

const TrackTimelineBar = React.memo(function TrackTimelineBar({
  playerRef,
  isReady,
  isPlaying,
  isStopped,
  trackKey,
  seekBump,
}: TrackTimelineBarProps) {
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isSeeking, setIsSeeking] = useState(false);
  const isSeekingRef = useRef(false);
  isSeekingRef.current = isSeeking;

  // Reset display immediately on track switch or explicit stop
  useEffect(() => {
    setCurrentTime(0);
    setDuration(0);
  }, [trackKey]);

  useEffect(() => {
    if (isStopped) {
      setCurrentTime(0);
    }
  }, [isStopped]);

  // Sync one-shot when drawer opens, seek happens, or playback resumes
  useEffect(() => {
    if (!isReady) return;
    const player = playerRef.current;
    if (!player || isSeekingRef.current) return;
    try {
      const d = player.getDuration();
      const t = player.getCurrentTime();
      if (Number.isFinite(d) && d > 0) setDuration(d);
      if (Number.isFinite(t) && t >= 0) setCurrentTime(t);
    } catch {
      // noop
    }
  }, [isReady, isPlaying, seekBump, playerRef]);

  // Poll ONLY while actively playing AND panel is mounted (unmounts when drawer closes)
  useEffect(() => {
    if (!isReady || !isPlaying) return;
    const timer = window.setInterval(() => {
      const player = playerRef.current;
      if (!player || isSeekingRef.current) return;
      try {
        const d = player.getDuration();
        const t = player.getCurrentTime();
        if (Number.isFinite(d) && d > 0) {
          setDuration((prev) => (Math.abs(prev - d) > 0.5 ? d : prev));
        }
        if (Number.isFinite(t) && t >= 0) {
          setCurrentTime((prev) => (Math.abs(prev - t) >= 0.45 ? t : prev));
        }
      } catch {
        // noop
      }
    }, 500);

    return () => window.clearInterval(timer);
  }, [isReady, isPlaying, playerRef]);

  const handleSeekCommit = (nextSec: number) => {
    setIsSeeking(false);
    setCurrentTime(nextSec);
    try {
      playerRef.current?.seekTo(nextSec, true);
    } catch {
      // noop
    }
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="pt-3.5 space-y-1.5">
      <div className="relative flex items-center">
        <input
          type="range"
          aria-label="Tua thời lượng bài hát"
          min={0}
          max={duration > 0 ? duration : 100}
          step={0.5}
          value={Math.min(currentTime, duration > 0 ? duration : 100)}
          onPointerDown={() => setIsSeeking(true)}
          onChange={(e) => setCurrentTime(parseFloat(e.target.value))}
          onPointerUp={(e) =>
            handleSeekCommit(parseFloat((e.target as HTMLInputElement).value))
          }
          onKeyUp={(e) =>
            handleSeekCommit(parseFloat((e.target as HTMLInputElement).value))
          }
          className="gold-range w-full cursor-pointer"
          style={{
            background: `linear-gradient(to right, #f7d57c 0%, #f7d57c ${progressPct}%, rgba(255, 240, 195, 0.2) ${progressPct}%, rgba(255, 240, 195, 0.2) 100%)`,
          }}
        />
      </div>
      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-amber-100/75">
        <span>{formatMusicTime(currentTime)}</span>
        <span>{duration > 0 ? formatMusicTime(duration) : '--:--'}</span>
      </div>
    </div>
  );
});

/**
 * Memoized playlist view so scrolling & searching stay locked at 60fps.
 */
interface MtpPlaylistListProps {
  items: Array<{ track: MtpTrack; idx: number }>;
  currentIndex: number;
  isPlaying: boolean;
  isBuffering: boolean;
  onSelectTrack: (idx: number) => void;
}

const MtpPlaylistList = React.memo(function MtpPlaylistList({
  items,
  currentIndex,
  isPlaying,
  isBuffering,
  onSelectTrack,
}: MtpPlaylistListProps) {
  return (
    <div
      className="max-h-52 overflow-y-auto overscroll-contain pr-1 space-y-1"
      style={{ contain: 'layout style' }}
    >
      {items.map(({ track, idx }) => {
        const active = idx === currentIndex;
        return (
          <button
            key={track.id}
            type="button"
            onClick={() => onSelectTrack(idx)}
            className={`w-full text-left flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-xs cursor-pointer transition-colors ${
              active
                ? 'bg-amber-300/20 border border-amber-200/50 text-[#fff6d6]'
                : 'border border-transparent hover:bg-white/8 text-amber-50/85'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-5 text-[11px] font-mono tabular-nums text-amber-200/65 shrink-0 text-center flex items-center justify-center">
                {active && isBuffering ? (
                  <Loader2 className="w-3 h-3 text-[#f8dc92] animate-spin" />
                ) : active && isPlaying ? (
                  <span className="inline-flex items-end gap-[2px] h-[11px]">
                    <span className="w-[2px] h-[11px] bg-[#f8dc92] rounded-full animate-eq-1" />
                    <span className="w-[2px] h-[11px] bg-[#f8dc92] rounded-full animate-eq-2" />
                    <span className="w-[2px] h-[11px] bg-[#f8dc92] rounded-full animate-eq-3" />
                  </span>
                ) : (
                  String(idx + 1).padStart(2, '0')
                )}
              </span>
              <div className="min-w-0">
                <div className="font-medium truncate">{track.title}</div>
                <div className="text-[10px] text-amber-100/55 truncate">{track.era}</div>
              </div>
            </div>
            <span className="text-[10px] font-mono tabular-nums text-amber-200/60 shrink-0">
              {track.year}
            </span>
          </button>
        );
      })}
      {items.length === 0 && (
        <p className="text-center text-xs text-amber-100/60 py-4">
          Không tìm thấy bài hát phù hợp.
        </p>
      )}
    </div>
  );
});

export function MusicPlayerWidget() {
  const [open, setOpen] = useState(false);
  const [currentIndex, setCurrentIndex] = useState<number>(() => pickRandomIndex());
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isStopped, setIsStopped] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [needsGestureUnlock, setNeedsGestureUnlock] = useState(false);
  const [volume, setVolume] = useState(65);
  const [muted, setMuted] = useState(false);
  const [shuffleMode, setShuffleMode] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [seekBump, setSeekBump] = useState(0);

  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const currentIndexRef = useRef(currentIndex);
  const shuffleRef = useRef(shuffleMode);
  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);
  const userPausedOrStoppedRef = useRef(false);
  const consecutiveErrorsRef = useRef(0);
  const switchDebounceRef = useRef<number | null>(null);
  const stallNudgeTimerRef = useRef<number | null>(null);
  const stallSkipTimerRef = useRef<number | null>(null);
  const pendingTrackRef = useRef<{ videoId: string; autoPlay: boolean } | null>(null);

  currentIndexRef.current = currentIndex;
  shuffleRef.current = shuffleMode;
  volumeRef.current = volume;
  mutedRef.current = muted;

  const currentTrack: MtpTrack = MTP_PLAYLIST[currentIndex] ?? MTP_PLAYLIST[0];

  const clearStallTimers = useCallback(() => {
    if (stallNudgeTimerRef.current) {
      window.clearTimeout(stallNudgeTimerRef.current);
      stallNudgeTimerRef.current = null;
    }
    if (stallSkipTimerRef.current) {
      window.clearTimeout(stallSkipTimerRef.current);
      stallSkipTimerRef.current = null;
    }
  }, []);

  const applyLowBandwidthQuality = useCallback((player: YTPlayerInstance | null) => {
    if (!player) return;
    try {
      // Request lowest video resolution so full-bitrate audio streams smoothly with 95% less video CPU/bandwidth
      player.setPlaybackQuality?.('small');
    } catch {
      // noop
    }
  }, []);

  const executeTrackLoad = useCallback(
    (videoId: string, autoPlay: boolean) => {
      const player = playerRef.current;
      if (!player) {
        pendingTrackRef.current = { videoId, autoPlay };
        return;
      }
      pendingTrackRef.current = null;

      try {
        if (!mutedRef.current) {
          player.unMute();
          player.setVolume(volumeRef.current);
        } else {
          player.mute();
        }

        if (autoPlay) {
          // loadVideoById already auto-starts playback; calling playVideo() immediately after can interrupt buffering
          player.loadVideoById({ videoId, suggestedQuality: 'small' });
        } else if (player.cueVideoById) {
          player.cueVideoById({ videoId, suggestedQuality: 'small' });
        } else {
          player.loadVideoById({ videoId, suggestedQuality: 'small' });
          player.pauseVideo();
        }
        applyLowBandwidthQuality(player);
      } catch {
        // Player may still be initializing; onReady flushes pendingTrackRef
        pendingTrackRef.current = { videoId, autoPlay };
      }
    },
    [applyLowBandwidthQuality]
  );

  const loadTrackByIndex = useCallback(
    (nextIdx: number, autoPlay = true) => {
      const safeIdx = ((nextIdx % MTP_PLAYLIST.length) + MTP_PLAYLIST.length) % MTP_PLAYLIST.length;
      setCurrentIndex(safeIdx);
      setIsStopped(false);
      setIsBuffering(autoPlay);
      userPausedOrStoppedRef.current = !autoPlay;
      setNeedsGestureUnlock(false);
      clearStallTimers();

      const track = MTP_PLAYLIST[safeIdx];
      if (!track) return;

      // Coalesce rapid song clicks so the YouTube IFrame bridge never jams
      if (switchDebounceRef.current) {
        window.clearTimeout(switchDebounceRef.current);
      }
      switchDebounceRef.current = window.setTimeout(() => {
        switchDebounceRef.current = null;
        executeTrackLoad(track.videoId, autoPlay);
      }, 90);
    },
    [clearStallTimers, executeTrackLoad]
  );

  const handleNext = useCallback(() => {
    const nextIdx = shuffleRef.current
      ? pickRandomIndex(currentIndexRef.current)
      : (currentIndexRef.current + 1) % MTP_PLAYLIST.length;
    loadTrackByIndex(nextIdx, true);
  }, [loadTrackByIndex]);

  const handlePrev = useCallback(() => {
    const player = playerRef.current;
    if (player) {
      try {
        if (player.getCurrentTime() > 4) {
          player.seekTo(0, true);
          setSeekBump((b) => b + 1);
          return;
        }
      } catch {
        // fallback to previous track
      }
    }
    const prevIdx = shuffleRef.current
      ? pickRandomIndex(currentIndexRef.current)
      : (currentIndexRef.current - 1 + MTP_PLAYLIST.length) % MTP_PLAYLIST.length;
    loadTrackByIndex(prevIdx, true);
  }, [loadTrackByIndex]);

  const handleSelectTrackFromList = useCallback(
    (idx: number) => {
      loadTrackByIndex(idx, true);
    },
    [loadTrackByIndex]
  );

  // Buffering / stall watchdog: nudges or skips automatically if a video stream hangs
  const armStallWatchdog = useCallback(() => {
    clearStallTimers();
    if (userPausedOrStoppedRef.current) return;

    stallNudgeTimerRef.current = window.setTimeout(() => {
      if (userPausedOrStoppedRef.current) return;
      const player = playerRef.current;
      if (!player) return;
      try {
        const st = player.getPlayerState();
        const YT = window.YT;
        if (YT && st !== YT.PlayerState.PLAYING && st !== YT.PlayerState.PAUSED) {
          applyLowBandwidthQuality(player);
          player.playVideo();
        }
      } catch {
        // noop
      }
    }, 6000);

    stallSkipTimerRef.current = window.setTimeout(() => {
      if (userPausedOrStoppedRef.current) return;
      const player = playerRef.current;
      if (!player) return;
      try {
        const st = player.getPlayerState();
        const YT = window.YT;
        if (YT && (st === YT.PlayerState.BUFFERING || st === YT.PlayerState.UNSTARTED)) {
          consecutiveErrorsRef.current += 1;
          if (consecutiveErrorsRef.current <= 4) {
            handleNext();
          } else {
            setIsBuffering(false);
            setIsPlaying(false);
          }
        }
      } catch {
        // noop
      }
    }, 11500);
  }, [applyLowBandwidthQuality, clearStallTimers, handleNext]);

  // Initialize offscreen 200x200 YouTube IFrame Player (minimum legitimate viewport prevents Chrome throttling)
  useEffect(() => {
    let cancelled = false;

    const initPlayer = async () => {
      try {
        const YT = await loadYouTubeIframeApi();
        if (cancelled || !ytHostRef.current) return;

        const mountEl = document.createElement('div');
        ytHostRef.current.innerHTML = '';
        ytHostRef.current.appendChild(mountEl);

        const initialTrack = MTP_PLAYLIST[currentIndexRef.current];

        const player = new YT.Player(mountEl, {
          width: 200,
          height: 200,
          videoId: initialTrack.videoId,
          playerVars: {
            autoplay: 1,
            controls: 0,
            disablekb: 1,
            fs: 0,
            iv_load_policy: 3,
            cc_load_policy: 0,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return;
              playerRef.current = ev.target;
              setIsReady(true);
              try {
                ev.target.setVolume(volumeRef.current);
                if (mutedRef.current) {
                  ev.target.mute();
                } else {
                  ev.target.unMute();
                }
                applyLowBandwidthQuality(ev.target);

                if (pendingTrackRef.current) {
                  const { videoId, autoPlay } = pendingTrackRef.current;
                  pendingTrackRef.current = null;
                  executeTrackLoad(videoId, autoPlay);
                } else if (!userPausedOrStoppedRef.current) {
                  ev.target.playVideo();
                }
              } catch {
                // Ignore initial autoplay block; gesture listener below handles unlock
              }

              // Check shortly after whether browser blocked unmuted autoplay
              window.setTimeout(() => {
                if (cancelled || userPausedOrStoppedRef.current) return;
                try {
                  const st = ev.target.getPlayerState();
                  if (st !== YT.PlayerState.PLAYING && st !== YT.PlayerState.BUFFERING) {
                    setIsBuffering(false);
                    setNeedsGestureUnlock(true);
                  }
                } catch {
                  // noop
                }
              }, 1400);
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              if (ev.data === YT.PlayerState.PLAYING) {
                consecutiveErrorsRef.current = 0;
                clearStallTimers();
                applyLowBandwidthQuality(ev.target);
                setIsPlaying(true);
                setIsBuffering(false);
                setIsStopped(false);
                setNeedsGestureUnlock(false);
              } else if (ev.data === YT.PlayerState.BUFFERING) {
                setIsBuffering(true);
                armStallWatchdog();
              } else if (ev.data === YT.PlayerState.PAUSED) {
                clearStallTimers();
                setIsPlaying(false);
                setIsBuffering(false);
              } else if (ev.data === YT.PlayerState.ENDED) {
                clearStallTimers();
                setIsPlaying(false);
                setIsBuffering(false);
                handleNext();
              }
            },
            onError: () => {
              if (cancelled) return;
              clearStallTimers();
              setIsBuffering(false);
              consecutiveErrorsRef.current += 1;
              if (consecutiveErrorsRef.current <= 5) {
                handleNext();
              } else {
                setIsPlaying(false);
              }
            },
          },
        });

        playerRef.current = player;
      } catch {
        // Network offline or YouTube blocked
      }
    };

    void initPlayer();

    return () => {
      cancelled = true;
      clearStallTimers();
      if (switchDebounceRef.current) {
        window.clearTimeout(switchDebounceRef.current);
      }
      try {
        playerRef.current?.destroy();
      } catch {
        // noop
      }
      playerRef.current = null;
    };
  }, [applyLowBandwidthQuality, armStallWatchdog, clearStallTimers, executeTrackLoad, handleNext]);

  // If browser autoplay policy blocked initial sound, unlock & start playing on the very first tap/key anywhere
  useEffect(() => {
    if (!needsGestureUnlock) return;

    const unlockPlayback = () => {
      if (userPausedOrStoppedRef.current) return;
      const player = playerRef.current;
      if (!player) return;
      try {
        if (!mutedRef.current) {
          player.unMute();
          player.setVolume(volumeRef.current);
        }
        applyLowBandwidthQuality(player);
        player.playVideo();
        setNeedsGestureUnlock(false);
      } catch {
        // noop
      }
    };

    window.addEventListener('pointerdown', unlockPlayback, { once: true, passive: true });
    window.addEventListener('keydown', unlockPlayback, { once: true });

    return () => {
      window.removeEventListener('pointerdown', unlockPlayback);
      window.removeEventListener('keydown', unlockPlayback);
    };
  }, [needsGestureUnlock, applyLowBandwidthQuality]);

  const handleTogglePlayPause = () => {
    const player = playerRef.current;
    if (!player) return;
    setNeedsGestureUnlock(false);

    if (isPlaying || isBuffering) {
      userPausedOrStoppedRef.current = true;
      clearStallTimers();
      try {
        player.pauseVideo();
      } catch {
        // noop
      }
      setIsPlaying(false);
      setIsBuffering(false);
    } else {
      userPausedOrStoppedRef.current = false;
      setIsStopped(false);
      setIsBuffering(true);
      try {
        if (!muted) {
          player.unMute();
          player.setVolume(volume);
        }
        applyLowBandwidthQuality(player);
        if (isStopped) {
          player.loadVideoById({ videoId: currentTrack.videoId, suggestedQuality: 'small' });
        } else {
          player.playVideo();
        }
        armStallWatchdog();
      } catch {
        setIsBuffering(false);
      }
    }
  };

  const handleStop = () => {
    const player = playerRef.current;
    userPausedOrStoppedRef.current = true;
    clearStallTimers();
    setNeedsGestureUnlock(false);
    setIsPlaying(false);
    setIsBuffering(false);
    setIsStopped(true);
    if (!player) return;
    try {
      player.stopVideo();
    } catch {
      // noop
    }
  };

  const handleSeekRelative = (deltaSeconds: number) => {
    const player = playerRef.current;
    if (!player) return;
    try {
      const now = player.getCurrentTime() || 0;
      const maxDur = player.getDuration() || 240;
      const nextTime = Math.max(0, Math.min(maxDur, now + deltaSeconds));
      player.seekTo(nextTime, true);
      setSeekBump((b) => b + 1);
    } catch {
      // noop
    }
  };

  const handleVolumeChange = (nextVol: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(nextVol)));
    setVolume(clamped);
    const shouldMute = clamped === 0;
    setMuted(shouldMute);
    const player = playerRef.current;
    if (!player) return;
    try {
      if (shouldMute) {
        player.mute();
      } else {
        player.unMute();
        player.setVolume(clamped);
      }
    } catch {
      // noop
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    const player = playerRef.current;
    if (!player) return;
    try {
      if (nextMuted) {
        player.mute();
      } else {
        player.unMute();
        player.setVolume(volume > 0 ? volume : 55);
        if (volume === 0) setVolume(55);
      }
    } catch {
      // noop
    }
  };

  const filteredPlaylist = useMemo(() => {
    return MTP_PLAYLIST.map((track, idx) => ({ track, idx })).filter(({ track }) =>
      matchesSearchQuery([track.title, track.year, track.era], searchTerm)
    );
  }, [searchTerm]);

  return (
    <>
      {/* Legitimate 200x200 offscreen YouTube IFrame host (prevents Chrome/YT micro-iframe throttling & audio stutter) */}
      <div
        ref={ytHostRef}
        aria-hidden="true"
        className="fixed -left-[260px] bottom-0 w-[200px] h-[200px] opacity-[0.01] pointer-events-none overflow-hidden -z-10"
      />

      {/* Floating Corner Spinning Gold Vinyl Trigger + Expandable Music Player */}
      <div className="fixed bottom-5 left-5 z-50 flex flex-col items-start gap-3">
        <AnimatePresence>
          {open && (
            <motion.section
              aria-label="Trình phát nhạc Sơn Tùng M-TP"
              initial={{ opacity: 0, y: 16, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={NATURAL_SPRING}
              className="relative w-[332px] sm:w-[368px] max-w-[calc(100vw-2.5rem)] rounded-3xl border border-[#f8de98]/55 bg-[#161009]/95 backdrop-blur-md text-amber-50 p-5 shadow-[inset_0_0_0_1px_rgba(255,244,212,0.16),0_0_22px_-6px_rgba(246,208,118,0.34),0_20px_48px_rgba(0,0,0,0.48)]"
            >
              {/* Header: Mini Spinning Disc + Track Info + Close */}
              <div className="flex items-center gap-3.5 pb-3.5 border-b border-amber-200/22">
                <div className="relative w-12 h-12 shrink-0 rounded-full p-[2px] bg-gradient-to-br from-[#fff5cc] via-[#eab949] to-[#8a5d10] shadow-[0_0_14px_rgba(246,208,118,0.4)]">
                  <img
                    src={`https://i.ytimg.com/vi/${currentTrack.videoId}/mqdefault.jpg`}
                    alt={currentTrack.title}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className={`w-full h-full rounded-full object-cover animate-vinyl-spin ${
                      isPlaying ? '' : 'vinyl-paused'
                    }`}
                  />
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 m-auto w-3 h-3 rounded-full bg-[#161009] border border-[#f8dc92]"
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#f8dc92]">
                    <Disc3 className="w-3 h-3 shrink-0" />
                    <span className="truncate">Sơn Tùng M-TP · {currentTrack.year}</span>
                  </div>
                  <h3 className="text-sm font-semibold text-white truncate mt-0.5">
                    {currentTrack.title}
                  </h3>
                  <p className="text-[11px] text-amber-100/65 truncate">
                    {isBuffering
                      ? 'Đang tải bài mượt...'
                      : isPlaying
                        ? 'Đang phát nhạc'
                        : isStopped
                          ? 'Đã dừng phát'
                          : needsGestureUnlock
                            ? 'Bấm Phát để nghe nhạc'
                            : 'Đang tạm dừng'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Thu gọn trình phát nhạc"
                  className="p-1.5 rounded-full border border-amber-200/30 bg-white/8 hover:bg-amber-200/20 text-amber-100 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Isolated Live Timeline Scrubber + Duration (only polls when open & playing) */}
              <TrackTimelineBar
                playerRef={playerRef}
                isReady={isReady}
                isPlaying={isPlaying}
                isStopped={isStopped}
                trackKey={currentTrack.id}
                seekBump={seekBump}
              />

              {/* Main Transport Controls: Shuffle | Prev | -10s | Play/Pause | Stop | +10s | Next */}
              <div className="pt-2.5 pb-3 flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => setShuffleMode((s) => !s)}
                  aria-label={shuffleMode ? 'Tắt phát ngẫu nhiên' : 'Bật phát ngẫu nhiên'}
                  title={shuffleMode ? 'Phát ngẫu nhiên: Bật' : 'Phát ngẫu nhiên: Tắt'}
                  className={`p-2 rounded-full cursor-pointer ${
                    shuffleMode
                      ? 'text-[#f8dc92] bg-amber-300/18 border border-amber-200/45'
                      : 'text-amber-100/55 hover:text-white'
                  }`}
                >
                  <Shuffle className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={handlePrev}
                  aria-label="Bài trước"
                  title="Bài trước"
                  className="p-2 rounded-full text-amber-100/85 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <SkipBack className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => handleSeekRelative(-10)}
                  aria-label="Tua lùi 10 giây"
                  title="Tua lùi 10 giây"
                  className="px-1.5 py-1.5 rounded-full text-amber-100/80 hover:text-[#f8dc92] hover:bg-white/10 cursor-pointer inline-flex items-center gap-0.5 text-[10px] font-semibold tabular-nums"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>10</span>
                </button>

                <button
                  type="button"
                  onClick={handleTogglePlayPause}
                  aria-label={isPlaying ? 'Tạm dừng' : 'Phát nhạc'}
                  title={isPlaying ? 'Tạm dừng (Pause)' : 'Phát (Play)'}
                  className="w-10 h-10 rounded-full flex items-center justify-center bg-gradient-to-br from-[#fff5cc] via-[#f5ca61] to-[#c98b1e] text-[#241604] shadow-[0_0_18px_rgba(248,212,118,0.58)] cursor-pointer shrink-0"
                >
                  {isBuffering ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleStop}
                  aria-label="Dừng hẳn"
                  title="Dừng hẳn (Stop)"
                  className="p-2 rounded-full text-amber-100/85 hover:text-[#f8dc92] hover:bg-white/10 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={() => handleSeekRelative(10)}
                  aria-label="Tua tới 10 giây"
                  title="Tua tới 10 giây"
                  className="px-1.5 py-1.5 rounded-full text-amber-100/80 hover:text-[#f8dc92] hover:bg-white/10 cursor-pointer inline-flex items-center gap-0.5 text-[10px] font-semibold tabular-nums"
                >
                  <span>10</span>
                  <RotateCw className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={handleNext}
                  aria-label="Bài tiếp theo"
                  title="Bài tiếp theo"
                  className="p-2 rounded-full text-amber-100/85 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>

              {/* Volume Bar */}
              <div className="flex items-center gap-2.5 pb-3.5 border-b border-amber-200/20">
                <button
                  type="button"
                  onClick={handleToggleMute}
                  aria-label={muted ? 'Bật âm thanh' : 'Tắt tiếng'}
                  className="p-1.5 rounded-full text-amber-100/85 hover:text-[#f8dc92] cursor-pointer shrink-0"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
                <input
                  type="range"
                  aria-label="Âm lượng"
                  min={0}
                  max={100}
                  step={1}
                  value={muted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(parseInt(e.target.value, 10))}
                  className="gold-range flex-1 cursor-pointer"
                  style={{
                    background: `linear-gradient(to right, #f7d57c 0%, #f7d57c ${muted ? 0 : volume}%, rgba(255, 240, 195, 0.2) ${muted ? 0 : volume}%, rgba(255, 240, 195, 0.2) 100%)`,
                  }}
                />
                <span className="text-[11px] font-mono tabular-nums text-amber-100/75 w-8 text-right shrink-0">
                  {muted ? 0 : volume}%
                </span>
              </div>

              {/* Full Sơn Tùng M-TP Track Selector (Memoized 60fps list) */}
              <div className="pt-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#fce29f]">
                    <ListMusic className="w-3.5 h-3.5" />
                    <span>Danh sách Sơn Tùng M-TP ({MTP_PLAYLIST.length} bài)</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => loadTrackByIndex(pickRandomIndex(currentIndex), true)}
                    className="text-[11px] text-amber-100/80 hover:text-[#f8dc92] cursor-pointer whitespace-nowrap"
                  >
                    Đổi ngẫu nhiên
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-amber-200/65 pointer-events-none" />
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Tìm tên bài hát..."
                    className="gold-input w-full rounded-xl bg-white/8 pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-amber-100/45 focus:outline-none"
                  />
                </div>

                <MtpPlaylistList
                  items={filteredPlaylist}
                  currentIndex={currentIndex}
                  isPlaying={isPlaying}
                  isBuffering={isBuffering}
                  onSelectTrack={handleSelectTrackFromList}
                />
              </div>
            </motion.section>
          )}
        </AnimatePresence>

        {/* Bottom-Left Spinning Gold Vinyl Disc Trigger Icon */}
        <div className="flex items-center gap-2.5">
          <motion.button
            type="button"
            onClick={() => {
              setOpen((v) => !v);
              if (needsGestureUnlock && !userPausedOrStoppedRef.current) {
                try {
                  playerRef.current?.unMute();
                  playerRef.current?.setVolume(volume);
                  applyLowBandwidthQuality(playerRef.current);
                  playerRef.current?.playVideo();
                  setNeedsGestureUnlock(false);
                } catch {
                  // noop
                }
              }
            }}
            aria-label={open ? 'Đóng trình phát nhạc' : 'Mở trình phát nhạc Sơn Tùng M-TP'}
            title={`Nhạc nền: ${currentTrack.title} — Sơn Tùng M-TP`}
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
            className="group relative w-14 h-14 rounded-full p-0 flex items-center justify-center cursor-pointer shadow-[0_0_22px_rgba(246,208,118,0.5),0_10px_24px_rgba(0,0,0,0.45)]"
          >
            {/* Outer Luminous Metallic Gold Ring */}
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full border border-[#fff2bf]/85 bg-gradient-to-br from-[#fff5cb] via-[#e7b446] to-[#87590d]"
            />

            {/* Spinning Gold-Grooved Vinyl Disc SVG */}
            <svg
              width="52"
              height="52"
              viewBox="0 0 56 56"
              fill="none"
              aria-hidden="true"
              className={`relative z-10 w-[52px] h-[52px] animate-vinyl-spin ${
                isPlaying ? '' : 'vinyl-paused'
              }`}
            >
              <defs>
                <radialGradient id="gold-vinyl-base" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#fff7d4" />
                  <stop offset="28%" stopColor="#f4cb66" />
                  <stop offset="56%" stopColor="#c58922" />
                  <stop offset="82%" stopColor="#7a4e0c" />
                  <stop offset="100%" stopColor="#d9a13a" />
                </radialGradient>
                <linearGradient id="gold-vinyl-sheen" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.65" />
                  <stop offset="32%" stopColor="#fff3bf" stopOpacity="0.06" />
                  <stop offset="68%" stopColor="#fff3bf" stopOpacity="0.06" />
                  <stop offset="100%" stopColor="#ffffff" stopOpacity="0.55" />
                </linearGradient>
              </defs>

              <circle cx="28" cy="28" r="26" fill="url(#gold-vinyl-base)" />
              <circle cx="28" cy="28" r="26" fill="url(#gold-vinyl-sheen)" />

              <circle cx="28" cy="28" r="22.5" stroke="#472b04" strokeOpacity="0.42" strokeWidth="0.9" />
              <circle cx="28" cy="28" r="19" stroke="#fff4cc" strokeOpacity="0.34" strokeWidth="0.7" />
              <circle cx="28" cy="28" r="15.5" stroke="#472b04" strokeOpacity="0.4" strokeWidth="0.9" />
              <circle cx="28" cy="28" r="12.2" stroke="#fff4cc" strokeOpacity="0.32" strokeWidth="0.7" />

              <path
                d="M 11 17 A 20 20 0 0 1 25 8.5"
                stroke="#ffffff"
                strokeOpacity="0.75"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              <path
                d="M 45 39 A 20 20 0 0 1 31 47.5"
                stroke="#fff7d1"
                strokeOpacity="0.65"
                strokeWidth="1.4"
                strokeLinecap="round"
              />

              <circle cx="28" cy="28" r="8.2" fill="#231505" stroke="#fce29f" strokeWidth="1.15" />
              <circle cx="28" cy="28" r="2.7" fill="#fff4cf" />
            </svg>

            {/* Tiny Floating Musical Status Dot when active */}
            {isPlaying && (
              <span
                aria-hidden="true"
                className="absolute -top-0.5 -right-0.5 z-20 w-3.5 h-3.5 rounded-full bg-[#fff5cf] border border-[#b57816] shadow-[0_0_8px_rgba(255,240,180,0.9)] flex items-center justify-center"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#b57816]" />
              </span>
            )}
          </motion.button>

          {/* Compact Subtle Song Pill when collapsed */}
          {!open && (
            <button
              type="button"
              onClick={() => {
                if (needsGestureUnlock) {
                  try {
                    playerRef.current?.unMute();
                    playerRef.current?.setVolume(volume);
                    applyLowBandwidthQuality(playerRef.current);
                    playerRef.current?.playVideo();
                    setNeedsGestureUnlock(false);
                  } catch {
                    // noop
                  }
                }
                setOpen(true);
              }}
              className="hidden sm:inline-flex items-center gap-2 max-w-[210px] px-3 py-1.5 rounded-full bg-[#1a130b]/78 border border-amber-200/40 backdrop-blur-sm text-[11px] text-amber-50/90 hover:border-amber-200/80 cursor-pointer shadow-lg"
            >
              <span className="truncate font-medium">
                {needsGestureUnlock
                  ? 'Chạm để phát nhạc'
                  : isBuffering
                    ? `Đang tải: ${currentTrack.title}`
                    : currentTrack.title}
              </span>
            </button>
          )}
        </div>
      </div>
    </>
  );
}
