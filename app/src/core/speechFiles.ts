import { File, Paths } from 'expo-file-system';

/**
 * Saves cloud speech audio in the cache (ADR 0024). The native player deletes
 * it after playing; the cache is cleared by Android anyway.
 */
export async function saveSpeechAudio(audio: ArrayBuffer): Promise<string> {
  const file = new File(Paths.cache, `speech-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mp3`);
  file.create({ overwrite: true });
  await file.write(new Uint8Array(audio));
  return file.uri;
}

/** Reads the voice session's recording (raw PCM, ADR 0027). The session deletes it. */
export async function readRecording(path: string): Promise<Uint8Array> {
  return new File(path.startsWith('file://') ? path : `file://${path}`).bytes();
}
