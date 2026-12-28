import React, { useState, useEffect, useRef } from 'react';
import { RaccoonPose } from '../types';
import { ProgressiveText } from '../components/ProgressiveText';
import { usePrefersReducedMotion } from '../components/usePrefersReducedMotion';

import greetingImg from '../assets/images/raccoon-greeting.webp';
import happyImg from '../assets/images/raccoon-happy.webp';
import thinkingImg from '../assets/images/raccoon-thinking.webp';
import diggingImg from '../assets/images/raccoon-digging.webp';
import sleepingImg from '../assets/images/raccoon-sleeping.webp';
import readingImg from '../assets/images/raccoon-reading.webp';

const POSE_IMAGES: Record<RaccoonPose, string> = {
  greeting: greetingImg,
  happy: happyImg,
  thinking: thinkingImg,
  digging: diggingImg,
  sleeping: sleepingImg,
  reading: readingImg,
};

interface MascotProps {
  pose?: RaccoonPose;
  size?: number;
  className?: string;
  speechBubble?: string;
  activeOutfit?: string;
  disableBreathing?: boolean;
  disableEntrance?: boolean;
  onSpeechComplete?: () => void;
  /** 'medal' is the round portrait; 'blend' dissolves the picture into a canvas-coloured background. */
  variant?: 'medal' | 'blend';
  /** A one-off reaction (hop, slump) or a standing habit (wave). Change `moodKey` to replay it. */
  mood?: 'idle' | 'cheer' | 'droop' | 'wave';
}

export const Mascot: React.FC<MascotProps> = ({
  pose = 'greeting',
  size = 140,
  className = '',
  speechBubble,
  disableBreathing = false,
  disableEntrance = false,
  onSpeechComplete,
  variant = 'medal',
  mood = 'idle',
}) => {
  const prefersReducedMotion = usePrefersReducedMotion();

  // Pose transition state for smooth crossfading
  const [currentPose, setCurrentPose] = useState<RaccoonPose>(pose);
  const [previousPose, setPreviousPose] = useState<RaccoonPose | null>(null);
  const [isCrossfading, setIsCrossfading] = useState(false);
  const transitionTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (pose !== currentPose) {
      if (prefersReducedMotion) {
        setCurrentPose(pose);
        setPreviousPose(null);
        setIsCrossfading(false);
        return;
      }

      setPreviousPose(currentPose);
      setCurrentPose(pose);
      setIsCrossfading(true);

      if (transitionTimerRef.current) {
        clearTimeout(transitionTimerRef.current);
      }

      // 250ms crossfade duration
      transitionTimerRef.current = setTimeout(() => {
        setPreviousPose(null);
        setIsCrossfading(false);
      }, 250);
    }

    return () => {
      if (transitionTimerRef.current) {
        clearTimeout(transitionTimerRef.current);
      }
    };
  }, [pose, currentPose, prefersReducedMotion]);

  const currentImgSrc = POSE_IMAGES[currentPose] || POSE_IMAGES.greeting;
  const previousImgSrc = previousPose ? (POSE_IMAGES[previousPose] || POSE_IMAGES.greeting) : null;

  return (
    <div
      className={`relative inline-flex flex-col items-center select-none ${
        !disableEntrance ? 'raccoon-entrance' : ''
      } ${className}`}
    >
      {/* Speech Bubble with Progressive Word-by-Word Text */}
      {speechBubble && (
        <div
          className="mb-3 max-w-xs bg-surface text-ink px-4 py-2.5 rounded-2xl shadow-card border border-edge text-sm font-medium relative text-center leading-relaxed cursor-pointer"
          title="Tocca per mostrare tutto il testo"
        >
          <ProgressiveText
            text={speechBubble}
            speedMs={28}
            onComplete={onSpeechComplete}
            allowSkip={true}
          />
          {/* Tip arrow pointing down to Rocky */}
          <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-t-[7px] border-t-surface" />
        </div>
      )}

      {/* Spotlight container with gentle breathing motion & pose crossfade */}
      <div
        className={`flex items-center justify-center overflow-hidden shrink-0 relative ${
          variant === 'blend' ? 'mascot-blend' : 'rounded-full bg-tela ring-1 ring-ink/10'
        } ${
          mood === 'cheer' ? 'animate-cheer' : mood === 'droop' ? 'animate-droop' : mood === 'wave' ? 'mascot-wave' : !disableBreathing ? 'raccoon-breathe' : ''
        }`}
        style={{ width: size, height: size }}
      >
        {/* Previous Image during crossfade */}
        {isCrossfading && previousImgSrc && (
          <img
            src={previousImgSrc}
            alt=""
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover select-none pointer-events-none opacity-0 z-0"
            style={{ transition: 'opacity 250ms ease-out' }}
          />
        )}

        {/* Current Active Pose Image */}
        <img
          src={currentImgSrc}
          alt=""
          referrerPolicy="no-referrer"
          className={`w-full h-full object-cover select-none relative z-10 transition-opacity ${
            isCrossfading ? 'duration-250 opacity-100' : 'opacity-100'
          }`}
          style={isCrossfading ? { transition: 'opacity 250ms ease-in' } : undefined}
        />
      </div>
    </div>
  );
};
export default Mascot;
