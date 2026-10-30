import { createContext } from 'react';

// Present only while the builder canvas is rendering live widgets: supplies the editing harness (selection, resize, toolbar)
// and the drop lanes. Outside the builder it is null, so the same <Widget> code renders the real page.
export const EditCtx = createContext(null);
