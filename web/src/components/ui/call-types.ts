export interface CallLine {
  who: "caller" | "saule";
  text: string;
  /** Russian translation of a Kazakh line. */
  ru?: string;
  /** [phrase inside text, pressure technique]. */
  marks: [string, string][];
  start: number;
  end: number;
}

export interface CallData {
  duration: number;
  /** Seconds per envelope value. */
  frame: number;
  /** Loudness of the recording, 0–1. */
  envelope: number[];
  lines: CallLine[];
}
