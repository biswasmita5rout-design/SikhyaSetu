import { HandLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../i18n';

interface LandingWaveDetectorProps {
  onWave: () => void;
}

type DetectorState = 'starting' | 'watching' | 'unavailable';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.0/wasm';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export function LandingWaveDetector({ onWave }: LandingWaveDetectorProps) {
  const { language } = useLanguage();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const frameRef = useRef<number | null>(null);
  const previousXRef = useRef<number | null>(null);
  const directionRef = useRef(0);
  const directionChangesRef = useRef(0);
  const gestureStartedRef = useRef(0);
  const lastWaveRef = useRef(0);
  const [state, setState] = useState<DetectorState>('starting');

  useEffect(() => {
    let active = true;

    const stop = () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      landmarkerRef.current?.close();
      frameRef.current = null;
      streamRef.current = null;
      landmarkerRef.current = null;
    };

    const detect = () => {
      const video = videoRef.current;
      const landmarker = landmarkerRef.current;
      if (!video || !landmarker || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        frameRef.current = requestAnimationFrame(detect);
        return;
      }

      const result = landmarker.detectForVideo(video, performance.now());
      const landmarks = result.landmarks[0];
      if (landmarks) {
        const wrist = landmarks[0];
        const fingertips = [landmarks[8], landmarks[12], landmarks[16], landmarks[20]];
        const handRaised = fingertips.every((point) => point && point.y < wrist.y - 0.02);
        const palmX = [0, 5, 9, 13, 17].reduce((total, index) => total + (landmarks[index]?.x ?? 0), 0) / 5;
        const previousX = previousXRef.current;
        if (handRaised && previousX !== null) {
          const delta = palmX - previousX;
          if (Math.abs(delta) > 0.012) {
            const direction = delta > 0 ? 1 : -1;
            if (directionRef.current && direction !== directionRef.current) {
              if (!gestureStartedRef.current) gestureStartedRef.current = Date.now();
              directionChangesRef.current += 1;
            }
            directionRef.current = direction;
            if (gestureStartedRef.current && Date.now() - gestureStartedRef.current > 2200) {
              directionChangesRef.current = 0;
              gestureStartedRef.current = Date.now();
            }
            if (directionChangesRef.current >= 3 && Date.now() - lastWaveRef.current > 3000) {
              lastWaveRef.current = Date.now();
              directionChangesRef.current = 0;
              gestureStartedRef.current = 0;
              onWave();
            }
          }
        } else if (!handRaised) {
          directionChangesRef.current = 0;
          directionRef.current = 0;
          gestureStartedRef.current = 0;
        }
        previousXRef.current = palmX;
      } else {
        previousXRef.current = null;
        directionChangesRef.current = 0;
        directionRef.current = 0;
      }
      frameRef.current = requestAnimationFrame(detect);
    };

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (active) setState('unavailable');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
        const vision = await FilesetResolver.forVisionTasks(WASM_URL);
        const landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          landmarker.close();
          return;
        }
        streamRef.current = stream;
        landmarkerRef.current = landmarker;
        const video = videoRef.current;
        if (!video) throw new Error('Landing camera is unavailable.');
        video.srcObject = stream;
        await video.play();
        setState('watching');
        frameRef.current = requestAnimationFrame(detect);
      } catch {
        stop();
        if (active) setState('unavailable');
      }
    };

    void start();
    return () => {
      active = false;
      stop();
    };
  }, [onWave]);

  const status = state === 'watching'
    ? language === 'or' ? 'ହାତ ହଲାଇଲେ ମିତ୍ର ମଧ୍ୟ ହାତ ହଲାଇବ।' : 'Wave your hand and Mitra will wave back.'
    : language === 'or' ? 'ହାତ ଚିହ୍ନଟ ପାଇଁ କ୍ୟାମେରା ଅନୁମତି ଦିଅନ୍ତୁ।' : 'Allow camera access to detect a hand wave.';

  return (
    <div className="landing-wave-detector" role="status" aria-live="polite">
      <video ref={videoRef} muted playsInline aria-hidden="true" />
      <span>{status}</span>
    </div>
  );
}
