/** Designer: edits made on the canvas and in the Properties panel, copy and paste, and the requests that go with them. */
import type { ShellToBackend } from '../Features/Common/Protocol/backend';
import type { HostToUi, UiToHost } from '../Features/Common/Protocol/messages';
import type { ApiEffect, Call, Done, Rejected } from './common';

/** Most designer requests change things, or are refused with a reason. */
type Changed = Done | Rejected;

/** The controls were cut: the effects, then the UI drops its selection. */
export interface Cut { kind: 'cut'; effects: ApiEffect[] }

/** The font files were imported: the effects, then the dialog learns the families. */
export interface FontsImported { kind: 'fontsImported'; effects: ApiEffect[]; items: HostToUi['fontImported']['items'] }

export interface DesignerApi {
  /** The edits of the canvas (and the bindings that make newly bound properties work). */
  ops(p: Call<UiToHost['ops']>): Promise<Changed>;
  /** Values for one size range of the page only. */
  setSizeProps(p: Call<UiToHost['setSizeProps']>): Promise<Changed>;
  setGradient(p: Call<UiToHost['setGradient']>): Promise<Changed>;
  setGridTracks(p: Call<UiToHost['setGridTracks']>): Promise<Changed>;
  setDataContext(p: Call<UiToHost['setDataContext']>): Promise<Changed>;
  setDesignData(p: Call<UiToHost['setDesignData']>): Promise<Changed>;
  /** Types the item template of a list on another class. */
  setItemType(p: Call<UiToHost['setItemType']>): Promise<Changed>;
  /** Types the item template again on the class the list's items have. */
  retypeTemplate(p: Call<UiToHost['retypeTemplate']>): Promise<Changed>;
  /** Opens the tab that edits a list's ItemTemplate. */
  openTemplate(p: Call<UiToHost['openTemplate']>): Promise<Changed>;
  setStateStyle(p: Call<UiToHost['setStateStyle']>): Promise<Changed>;
  /** Writes the event attribute and a handler stub, then shows the handler. */
  wireEvent(p: Call<UiToHost['wireEvent']>): Promise<Changed>;
  /** Copies the controls to the clipboard; a cut also removes them. */
  copy(p: Call<UiToHost['copy']>): Promise<Done | Cut>;
  pasteText(p: Call<ShellToBackend['pasteText']>): Promise<Changed>;
  goToCode(p: Call<UiToHost['goToCode']>): Promise<Changed>;
  importImage(p: Call<ShellToBackend['importImage']>): Promise<Changed>;
  importFonts(p: Call<ShellToBackend['importFonts']>): Promise<Rejected | FontsImported>;
}
