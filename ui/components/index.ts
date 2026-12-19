/* The component kit's entry: everything a UI module imports, and window.DesignerUI for ui/designer.js,
 * which is still a plain script. Built to out/ui/kit.js and out/ui/kit.css (scripts/build-ui.js). */
import * as core from './core';
import { Button, IconButton } from './button';
import { TextInput, Select } from './inputs';
import { Checkbox, Switch, Segmented } from './toggles';
import { Field, Section, Badge } from './layout';
import { Modal } from './modal';

export * from './core';
export * from './button';
export * from './inputs';
export * from './toggles';
export * from './layout';
export * from './modal';

export const DesignerUI = { ...core, Button, IconButton, TextInput, Select, Checkbox, Switch, Segmented, Field, Section, Badge, Modal };
export type DesignerUIKit = typeof DesignerUI;

declare global {
  interface Window { DesignerUI: DesignerUIKit }
}

window.DesignerUI = DesignerUI;
