import { useEffect, useRef } from 'react';

interface TimerProps {
  seconds: number;
  totalSeconds: number;
  isRunning: boolean;
  onTimeout: () => void;
  onTick: (remaining: number) => void;
}

export default function Timer({ seconds, totalSeconds, isRunning, onTimeout, onTick }: TimerProps) {
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const secondsRef = useRef(seconds);
  const hasTimedOut = useRef(seconds <= 0);

  useEffect(() => {
    secondsRef.current = seconds;
    if (seconds > 0) {
      hasTimedOut.current = false;
    } else {
      hasTimedOut.current = true;
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }
  }, [seconds]);

  useEffect(() => {
    if (isRunning && secondsRef.current > 0 && !hasTimedOut.current) {
      if (intervalRef.current) clearInterval(intervalRef.current);

      intervalRef.current = setInterval(() => {
        const next = secondsRef.current - 1;
        secondsRef.current = next;
        onTick(Math.max(0, next));

        if (next <= 0) {
          if (!hasTimedOut.current) {
            hasTimedOut.current = true;
            if (intervalRef.current) {
              clearInterval(intervalRef.current);
              intervalRef.current = null;
            }
            onTimeout();
          }
        }
      }, 1000);
    } else {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [isRunning, onTimeout, onTick]);

  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.max(0, seconds / totalSeconds);
  const dashOffset = circumference * (1 - progress);

  const getColor = () => {
    if (progress > 0.5) return '#10B981';
    if (progress > 0.25) return '#F59E0B';
    return '#EF4444';
  };

  const displaySeconds = Math.max(0, seconds);
  const min = Math.floor(displaySeconds / 60);
  const sec = displaySeconds % 60;
  const timeStr = `${min}:${sec.toString().padStart(2, '0')}`;

  return (
    <div className="timer-ring">
      <svg width="80" height="80" viewBox="0 0 80 80">
        <circle className="timer-ring-bg" cx="40" cy="40" r={radius} />
        <circle
          className="timer-ring-fg"
          cx="40"
          cy="40"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          stroke={getColor()}
        />
      </svg>
      <div className="timer-text">
        <span className="timer-seconds" style={{ color: getColor() }}>
          {timeStr}
        </span>
        <span className="timer-label">left</span>
      </div>
    </div>
  );
}
