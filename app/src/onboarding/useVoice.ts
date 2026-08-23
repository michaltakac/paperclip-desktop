import { useCallback, useEffect, useRef, useState } from "react";
import { onboardBridge } from "../lib/onboarding";

interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}

type RecognitionCtor = new () => SpeechRecognitionLike;

function recognitionCtor(): RecognitionCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function recorderMime(): string {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the recording."));
    reader.readAsDataURL(blob);
  });
}

/**
 * Spoken replies from the setup agent, plus optional dictation.
 *
 * Synthesis and transcription both happen in the main process so the
 * ElevenLabs key never reaches the renderer. Chromium's Web Speech API is
 * only a last resort — it is present in Electron but almost never works.
 */
export function useVoice(enabledInitially = true) {
  const [enabled, setEnabled] = useState(enabledInitially);
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [available, setAvailable] = useState(false);
  const [dictationSupported, setDictationSupported] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const onTextRef = useRef<(text: string) => void>(() => undefined);
  const pendingStopRef = useRef<{
    resolve: (text: string) => void;
    reject: (error: Error) => void;
  } | null>(null);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const elevenlabsRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void onboardBridge()
      .status()
      .then((status) => {
        if (cancelled) return;
        elevenlabsRef.current = status.elevenlabs;
        setAvailable(status.elevenlabs);
        setDictationSupported(
          status.elevenlabs || recognitionCtor() !== null,
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const stopPlayback = useCallback(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    setSpeaking(false);
  }, []);

  const speak = useCallback(async (text: string) => {
    if (!enabledRef.current) return;
    try {
      const res = await onboardBridge().speak(text);
      if (!res.ok || !res.audio || !enabledRef.current) return;
      audioRef.current?.pause();
      const audio = new Audio(res.audio);
      audioRef.current = audio;
      setSpeaking(true);
      audio.onended = () => setSpeaking(false);
      audio.onerror = () => setSpeaking(false);
      await audio.play().catch(() => setSpeaking(false));
    } catch {
      setSpeaking(false);
    }
  }, []);

  const toggle = useCallback(() => {
    setEnabled((prev) => {
      if (prev) stopPlayback();
      return !prev;
    });
  }, [stopPlayback]);

  const releaseMic = useCallback(() => {
    recorderRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    chunksRef.current = [];
    setListening(false);
  }, []);

  const transcribeRecording = useCallback(async (blob: Blob): Promise<string> => {
    setTranscribing(true);
    try {
      const data = await blobToBase64(blob);
      const res = await onboardBridge().transcribe({
        mimeType: blob.type || "audio/webm",
        data,
      });
      if (!res.ok || !res.text) {
        throw new Error(res.error ?? "Nothing spoken was recognised.");
      }
      onTextRef.current(res.text);
      return res.text;
    } finally {
      setTranscribing(false);
    }
  }, []);

  const finishRecording = useCallback(async (): Promise<string> => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      releaseMic();
      return "";
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        resolve(new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" }));
      };
      recorder.onerror = () => reject(new Error("The recording failed."));
      recorder.stop();
    });
    releaseMic();

    if (blob.size < 200) {
      throw new Error("That recording was too short. Hold the mic a moment and try again.");
    }
    return transcribeRecording(blob);
  }, [releaseMic, transcribeRecording]);

  const startWebSpeech = useCallback((onText: (text: string) => void): boolean => {
    const Ctor = recognitionCtor();
    if (!Ctor) return false;

    const recognition = new Ctor();
    recognition.lang = navigator.language || "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      let transcript = "";
      for (let i = 0; i < event.results.length; i += 1) {
        transcript += event.results[i][0]?.transcript ?? "";
      }
      onText(transcript.trim());
    };
    recognition.onerror = (event) => {
      const reason = event.error ?? "failed";
      setError(
        reason === "not-allowed"
          ? "Microphone access was denied."
          : "Spoken input isn't available in this window. Type your reply instead.",
      );
      setListening(false);
      recognitionRef.current = null;
      pendingStopRef.current?.resolve("");
      pendingStopRef.current = null;
    };
    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
      pendingStopRef.current?.resolve("");
      pendingStopRef.current = null;
    };

    recognitionRef.current = recognition;
    recognition.start();
    setListening(true);
    return true;
  }, []);

  const startDictation = useCallback(
    async (onText: (text: string) => void): Promise<boolean> => {
      onTextRef.current = onText;
      setError(null);

      if (elevenlabsRef.current && typeof MediaRecorder !== "undefined") {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          const mime = recorderMime();
          const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
          chunksRef.current = [];
          recorder.ondataavailable = (event) => {
            if (event.data.size > 0) chunksRef.current.push(event.data);
          };
          streamRef.current = stream;
          recorderRef.current = recorder;
          recorder.start();
          setListening(true);
          return true;
        } catch (caught) {
          const message = caught instanceof Error ? caught.message : String(caught);
          setError(
            /denied|not allowed|permission/i.test(message)
              ? "Microphone access was denied. Allow it for Paperclip in System Settings."
              : "Couldn't open the microphone.",
          );
          releaseMic();
          return false;
        }
      }

      if (startWebSpeech(onText)) return true;
      setError("Spoken input isn't available here. Type your reply instead.");
      return false;
    },
    [releaseMic, startWebSpeech],
  );

  const finishDictation = useCallback(async (): Promise<string> => {
    if (recorderRef.current) {
      try {
        return await finishRecording();
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : String(caught);
        setError(message);
        return "";
      }
    }

    if (recognitionRef.current) {
      const spoken = await new Promise<string>((resolve) => {
        pendingStopRef.current = { resolve, reject: () => resolve("") };
        recognitionRef.current?.stop();
      });
      recognitionRef.current = null;
      setListening(false);
      return spoken;
    }

    return "";
  }, [finishRecording]);

  const stopDictation = useCallback(() => {
    void finishDictation();
  }, [finishDictation]);

  useEffect(
    () => () => {
      audioRef.current?.pause();
      recognitionRef.current?.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  return {
    enabled,
    available,
    speaking,
    listening,
    transcribing,
    dictationSupported,
    error,
    speak,
    toggle,
    stop: stopPlayback,
    startDictation,
    stopDictation,
    finishDictation,
  };
}
