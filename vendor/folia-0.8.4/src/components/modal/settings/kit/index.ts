// Anc-music, 2026-12-20: adapt stage integration to the local player. See NOTICE.md in the Folia source tree.
// src/components/modal/settings/kit/index.ts
// The parts every settings page is built from. A page imports from here and nowhere else in kit/.

export { Button } from './Button';
export { Group } from './Group';
export { SAMPLE_COVERS, useSettingsKitTheme } from './kitTheme';
export { Link } from './Link';
export { kitTransition, useKitReducedMotion } from './motion';
export { option, type SettingsGroupDef, type SettingsOptionDef } from './options';
export { PictureChecks } from './PictureChecks';
export { PictureGrid, type PictureState } from './PictureGrid';
export { Reveal } from './Reveal';
export { Row } from './Row';
export { Segmented } from './Segmented';
export { Select } from './Select';
export { Slider } from './Slider';
export { Status } from './Status';
export { Tabs } from './Tabs';
export { TextArea } from './TextArea';
export { TextField } from './TextField';
export { Toggle } from './Toggle';
export { Tooltip } from './Tooltip';
export { Value } from './Value';
export { ColorField } from './ColorField';
export { ColorPicker } from './ColorPicker';
export { ColorWells } from './ColorWells';
export { FIELD_CLASS, FIELD_SURFACE_CLASS } from './TextField';
