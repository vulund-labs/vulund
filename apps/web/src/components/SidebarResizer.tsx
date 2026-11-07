import {useCallback, useRef} from 'react';

interface SidebarResizerProps {
  width: number;
  min: number;
  max: number;
  onWidth: (width: number) => void;
}

/**
 * Splitter for the left sidebar. Supports pointer dragging and keyboard
 * resizing (Left/Right arrows, Home/End) with an ARIA separator role.
 */
export function SidebarResizer({width, min, max, onWidth}: SidebarResizerProps) {
  const drag = useRef<{x: number; width: number} | null>(null);

  const clamp = useCallback((value: number) => Math.round(Math.min(max, Math.max(min, value))), [min, max]);

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    drag.current = {x: event.clientX, width};
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    onWidth(clamp(drag.current.width + (event.clientX - drag.current.x)));
  }

  function onPointerUp(event: React.PointerEvent<HTMLDivElement>) {
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 40 : 12;
    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        onWidth(clamp(width - step));
        break;
      case 'ArrowRight':
        event.preventDefault();
        onWidth(clamp(width + step));
        break;
      case 'Home':
        event.preventDefault();
        onWidth(min);
        break;
      case 'End':
        event.preventDefault();
        onWidth(max);
        break;
      default:
        break;
    }
  }

  return (
    <div
      className="sidebar-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      data-testid="sidebar-resizer"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
    />
  );
}
