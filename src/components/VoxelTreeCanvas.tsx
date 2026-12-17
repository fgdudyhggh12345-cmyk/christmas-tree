import { useEffect, useRef } from 'react';
import type { LocalNotification, SharedGift } from '../types/voxelTree';
import { VoxelTreeScene } from '../three/VoxelTreeScene';

interface VoxelTreeCanvasProps {
  notifications: LocalNotification[];
  gifts: SharedGift[];
  autoRotate: boolean;
  sendBurstTick: number;
  onOrnamentClick: (id: string) => void;
  onGiftClick: (id: string) => void;
  onStarClick?: () => void;
  onHoverChange?: (hover: { kind: 'ornament' | 'gift'; id: string } | null) => void;
}

export function VoxelTreeCanvas({
  notifications,
  gifts,
  autoRotate,
  sendBurstTick,
  onOrnamentClick,
  onGiftClick,
  onStarClick,
  onHoverChange,
}: VoxelTreeCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<VoxelTreeScene | null>(null);
  const callbacksRef = useRef({ onOrnamentClick, onGiftClick, onStarClick, onHoverChange });

  useEffect(() => {
    callbacksRef.current = { onOrnamentClick, onGiftClick, onStarClick, onHoverChange };
    sceneRef.current?.setCallbacks({
      onOrnamentClick: (id) => callbacksRef.current.onOrnamentClick(id),
      onGiftClick: (id) => callbacksRef.current.onGiftClick(id),
      onStarClick: () => callbacksRef.current.onStarClick?.(),
      onHoverChange: (h) => callbacksRef.current.onHoverChange?.(h),
    });
  }, [onOrnamentClick, onGiftClick, onStarClick, onHoverChange]);

  // Mount WebGLRenderer once
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const scene = new VoxelTreeScene(el, {
      onOrnamentClick: (id) => callbacksRef.current.onOrnamentClick(id),
      onGiftClick: (id) => callbacksRef.current.onGiftClick(id),
      onStarClick: () => callbacksRef.current.onStarClick?.(),
      onHoverChange: (h) => callbacksRef.current.onHoverChange?.(h),
    });
    sceneRef.current = scene;
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.setAutoRotate(autoRotate);
  }, [autoRotate]);

  useEffect(() => {
    sceneRef.current?.updateNotifications(notifications);
  }, [notifications]);

  useEffect(() => {
    sceneRef.current?.updateGifts(gifts);
  }, [gifts]);

  useEffect(() => {
    if (sendBurstTick > 0) {
      sceneRef.current?.triggerSendBurst();
    }
  }, [sendBurstTick]);

  return (
    <div
      ref={mountRef}
      className="w-full h-full relative cursor-grab active:cursor-grabbing"
      aria-label="Interactive 3D Voxel Christmas Tree"
    />
  );
}
