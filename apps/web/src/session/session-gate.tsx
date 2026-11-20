import { useT } from '@cupula/i18n/react';
import { ScreenLayer, useDensity, useTheme } from '@cupula/ui';
import { useEffect, useRef, type ReactNode } from 'react';
import { useSettings } from '../api/hooks.ts';
import {
  LoadingScreen,
  LoginScreen,
  SetupScreen,
  UnlockScreen,
  UnreachableScreen,
} from './auth-screens.tsx';
import { useSession } from './session.tsx';

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
const IDLE_CHECK_MS = 15_000;

function IdleLock({ minutes }: { minutes: number }) {
  const { lock } = useSession();
  const lastActivity = useRef(0);

  useEffect(() => {
    lastActivity.current = Date.now();
    const touch = () => {
      lastActivity.current = Date.now();
    };
    for (const name of ACTIVITY_EVENTS) {
      window.addEventListener(name, touch, { passive: true, capture: true });
    }
    const timer = window.setInterval(() => {
      if (Date.now() - lastActivity.current >= minutes * 60_000) {
        lock().catch(() => undefined);
      }
    }, IDLE_CHECK_MS);
    return () => {
      for (const name of ACTIVITY_EVENTS) {
        window.removeEventListener(name, touch, { capture: true });
      }
      window.clearInterval(timer);
    };
  }, [minutes, lock]);

  return null;
}

function SessionServices() {
  const { data } = useSettings();
  const { setChoice } = useTheme();
  const { setDensity } = useDensity();
  const theme = data?.theme;
  const density = data?.density;

  useEffect(() => {
    if (theme) setChoice(theme);
  }, [theme, setChoice]);
  useEffect(() => {
    if (density) setDensity(density);
  }, [density, setDensity]);

  return data ? <IdleLock minutes={data.autoLockMinutes} /> : null;
}

export function SessionGate({ children }: { children: ReactNode }) {
  const t = useT();
  const { phase, locked } = useSession();
  const previous = useRef(phase);

  useEffect(() => {
    const cameFromAuth = previous.current === 'setup' || previous.current === 'login';
    previous.current = phase;
    if (phase === 'ready' && cameFromAuth) document.getElementById('conteudo')?.focus();
  }, [phase]);

  if (phase === 'loading') return <LoadingScreen />;
  if (phase === 'unreachable') return <UnreachableScreen />;
  if (phase === 'setup') return <SetupScreen />;
  if (phase === 'login') return <LoginScreen />;
  return (
    <>
      {children}
      {locked ? null : <SessionServices />}
      <ScreenLayer open={locked} title={t('auth.unlock.title')}>
        <UnlockScreen />
      </ScreenLayer>
    </>
  );
}
