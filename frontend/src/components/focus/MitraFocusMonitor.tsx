import { Camera, CameraOff, Eye, LoaderCircle, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { Language } from '../../types';
import { useLanguage } from '../../i18n';
import { speakWithSystemVoice } from '../../lib/speechSynthesis';

interface MitraFocusMonitorProps {
  language: Language;
}

type MonitorState = 'idle' | 'loading' | 'monitoring' | 'error';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.0/wasm';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const LEFT_EYE = [362, 385, 387, 263, 373, 380];
const RIGHT_EYE = [33, 160, 158, 133, 153, 144];

function distance(first: { x: number; y: number }, second: { x: number; y: number }) {
  return Math.hypot(first.x - second.x, first.y - second.y);
}

function eyeAspectRatio(landmarks: Array<{ x: number; y: number }>, indices: number[]) {
  const [outer, upperOuter, upperInner, inner, lowerInner, lowerOuter] = indices.map((index) => landmarks[index]);
  if (!outer || !upperOuter || !upperInner || !inner || !lowerInner || !lowerOuter) return 1;
  return (distance(upperOuter, lowerOuter) + distance(upperInner, lowerInner)) / (2 * distance(outer, inner));
}

export function MitraFocusMonitor({ language }: MitraFocusMonitorProps) {
  const { t } = useLanguage();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const closedFramesRef = useRef(0);
  const lastReminderRef = useRef(0);
  const [state, setState] = useState<MonitorState>('idle');
  const [status, setStatus] = useState(t('focusReady'));
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    setStatus(state === 'idle' ? t('focusReady') : status);
  }, [language, state, t]);

  useEffect(() => () => {
    if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    landmarkerRef.current?.close();
  }, []);

  const stopMonitoring = () => {
    if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
    animationFrameRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    landmarkerRef.current?.close();
    landmarkerRef.current = null;
    closedFramesRef.current = 0;
    setState('idle');
    setStatus(t('focusReady'));
  };

  const remindLearner = () => {
    const now = Date.now();
    if (now - lastReminderRef.current < 5000) return;
    lastReminderRef.current = now;
    const reminder = language === 'or' ? 'ଉଠନ୍ତୁ! ଆଖି ଖୋଲି ଶିଖିବା ଜାରି ରଖନ୍ତୁ।' : 'Wake up! Open your eyes and keep learning.';
    setStatus(reminder);
    const playback = speakWithSystemVoice(reminder, language, () => setSpeaking(false));
    setSpeaking(playback.started);
  };

  const monitorFrame = () => {
    const video = videoRef.current;
    const landmarker = landmarkerRef.current;
    if (!video || !landmarker || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      animationFrameRef.current = requestAnimationFrame(monitorFrame);
      return;
    }

    const result = landmarker.detectForVideo(video, performance.now());
    const landmarks = result.faceLandmarks[0];
    if (!landmarks) {
      closedFramesRef.current = 0;
      setStatus(t('focusNoFace'));
    } else {
      const leftRatio = eyeAspectRatio(landmarks, LEFT_EYE);
      const rightRatio = eyeAspectRatio(landmarks, RIGHT_EYE);
      const eyesClosed = (leftRatio + rightRatio) / 2 < 0.18;
      closedFramesRef.current = eyesClosed ? closedFramesRef.current + 1 : 0;
      setStatus(eyesClosed ? t('focusEyesClosed') : t('focusWatching'));
      if (closedFramesRef.current >= 3) {
        closedFramesRef.current = 0;
        remindLearner();
      }
    }
    animationFrameRef.current = requestAnimationFrame(monitorFrame);
  };

  const startMonitoring = async () => {
    if (state === 'monitoring' || state === 'loading') return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setState('error');
      setStatus(t('focusCameraUnsupported'));
      return;
    }
    setState('loading');
    setStatus(t('focusStarting'));
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      streamRef.current = stream;
      const vision = await FilesetResolver.forVisionTasks(WASM_URL);
      const options = {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' as const },
        runningMode: 'VIDEO' as const,
        numFaces: 1,
        minFaceDetectionConfidence: 0.5,
        minFacePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      };
      let landmarker: FaceLandmarker;
      try {
        landmarker = await FaceLandmarker.createFromOptions(vision, options);
      } catch {
        landmarker = await FaceLandmarker.createFromOptions(vision, {
          ...options,
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
        });
      }
      landmarkerRef.current = landmarker;
      const video = videoRef.current;
      if (!video) throw new Error('Camera preview is unavailable.');
      video.srcObject = stream;
      await video.play();
      setState('monitoring');
      setStatus(t('focusWatching'));
      animationFrameRef.current = requestAnimationFrame(monitorFrame);
    } catch (reason) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      landmarkerRef.current?.close();
      landmarkerRef.current = null;
      setState('error');
      setStatus(reason instanceof DOMException && reason.name === 'NotAllowedError'
        ? t('focusPermissionDenied')
        : reason instanceof DOMException && ['NotReadableError', 'AbortError'].includes(reason.name)
          ? t('focusCameraInUse')
          : t('focusStartFailed'));
    }
  };

  return (
    <section className="focus-monitor" aria-labelledby="focus-monitor-title">
      <div className="focus-monitor-heading">
        <div>
          <div className="page-eyebrow">{t('trackMyDay')}</div>
          <h2 id="focus-monitor-title">{t('focusTitle')}</h2>
        </div>
        <Eye size={19} aria-hidden="true" />
      </div>
      <p className="section-caption">{t('focusPrivacy')}</p>
      <div className="focus-camera">
        <video ref={videoRef} muted playsInline aria-label={t('focusCameraPreview')} />
        {state !== 'monitoring' && <div className="focus-camera-placeholder"><Camera size={24} /><span>{t('focusCameraOff')}</span></div>}
      </div>
      <div className={`focus-status focus-status-${state}`} role="status">
        {state === 'loading' && <LoaderCircle size={14} className="animate-spin" />}
        {state === 'monitoring' && <span className="focus-live-dot" />}
        {state === 'error' ? <CameraOff size={14} /> : null}
        <span>{status}</span>
      </div>
      <div className="focus-actions">
        {state === 'monitoring' ? (
          <button className="secondary-button" onClick={stopMonitoring}><CameraOff size={15} /> {t('focusStop')}</button>
        ) : (
          <button className="primary-button" onClick={() => void startMonitoring()} disabled={state === 'loading'}><Camera size={15} /> {t('focusStart')}</button>
        )}
        {speaking && <Volume2 size={15} className="focus-speaking" aria-label={t('speaking')} />}
      </div>
    </section>
  );
}
