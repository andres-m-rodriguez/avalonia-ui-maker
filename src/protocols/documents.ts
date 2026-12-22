/** The text of the files open in the editor, unsaved typing included, so the backend reads what the person sees. */
export interface DocumentsApi {
  /** Here is the current text of an open file. Nothing is written to disk. */
  set(p: { file: string; text: string }): Promise<void>;
  /** The file was closed: read it from disk again. Nothing is deleted. */
  remove(p: { file: string }): Promise<void>;
}
