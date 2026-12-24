import { useCallback, useEffect, useRef, useState } from 'react';
import type { TilawaModelInfo } from '@tilawa/core';
import { ModelManager } from '@/engine/ModelManager';
import { OnnxRuntimeNativeAdapter } from '@/engine/RecitationEngineAdapter';

export function useModelBootstrap() {
  const [isPreparingModel, setIsPreparingModel] = useState(false);
  const [engineInfo, setEngineInfo] = useState<TilawaModelInfo | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);

  const modelManagerRef = useRef<ModelManager | null>(null);
  if (!modelManagerRef.current) modelManagerRef.current = new ModelManager();
  const engineAdapterRef = useRef<OnnxRuntimeNativeAdapter | null>(null);
  if (!engineAdapterRef.current) engineAdapterRef.current = new OnnxRuntimeNativeAdapter();

  const preparingPromiseRef = useRef<Promise<boolean> | null>(null);
  const preparingEpochRef = useRef(0);
  const foregroundWaitersRef = useRef(0);
  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      preparingEpochRef.current += 1;
      preparingPromiseRef.current = null;
      void engineAdapterRef.current?.dispose();
    };
  }, []);

  const ensureEngineReady = useCallback(
    async (options?: { silent?: boolean }): Promise<boolean> => {
      const silent = options?.silent === true;
      if (!silent) {
        foregroundWaitersRef.current += 1;
        if (!unmountedRef.current) {
          setIsPreparingModel(true);
        }
      }

      try {
        if (engineAdapterRef.current!.isReady && !preparingPromiseRef.current) {
          return true;
        }
        if (preparingPromiseRef.current) {
          return await preparingPromiseRef.current;
        }

        const jobEpoch = preparingEpochRef.current;
        const job = (async () => {
          if (!silent) {
            setEngineError(null);
          }
          try {
            const ensured = await modelManagerRef.current!.ensureBundledLiteModel();
            if (unmountedRef.current || preparingEpochRef.current !== jobEpoch) {
              return false;
            }
            const info = await engineAdapterRef.current!.initialize({
              modelPath: ensured.localPath,
              descriptor: ensured.descriptor,
              sha256: ensured.sha256,
              verifierPath: ensured.verifierLocalPath,
              verifierDescriptor: ensured.verifierDescriptor,
              verifierSha256: ensured.verifierSha256,
              gate: ensured.gate,
            });
            if (unmountedRef.current || preparingEpochRef.current !== jobEpoch) {
              return false;
            }
            setEngineInfo(info);
            return true;
          } catch (err) {
            if (
              !unmountedRef.current &&
              preparingEpochRef.current === jobEpoch &&
              (!silent || foregroundWaitersRef.current > 0)
            ) {
              setEngineError(err instanceof Error ? err.message : String(err));
            }
            return false;
          } finally {
            if (preparingEpochRef.current === jobEpoch) {
              preparingPromiseRef.current = null;
            }
          }
        })();

        preparingPromiseRef.current = job;
        return await job;
      } finally {
        if (!silent) {
          foregroundWaitersRef.current = Math.max(0, foregroundWaitersRef.current - 1);
          if (!unmountedRef.current) {
            setIsPreparingModel(foregroundWaitersRef.current > 0);
          }
        }
      }
    },
    []
  );

  /**
   * Ensures the bundled Lite v2 ONNX model is unpacked and warmed when triggered by a user
   * playback/test/voice action (never eagerly on app launch).
   */
  const preloadEngine = useCallback(async (): Promise<boolean> => {
    if (engineAdapterRef.current?.isReady) return true;
    if (preparingPromiseRef.current) {
      return await preparingPromiseRef.current;
    }
    return ensureEngineReady({ silent: true });
  }, [ensureEngineReady]);

  return {
    engineAdapterRef,
    isPreparingModel,
    engineInfo,
    engineError,
    setEngineError,
    ensureEngineReady,
    preloadEngine,
  };
}
