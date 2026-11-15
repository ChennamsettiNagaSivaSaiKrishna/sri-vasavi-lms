// SheetJS ships inside the app (a separate chunk, fetched only when a spreadsheet is read or written). It used to be fetched from a public CDN at
// run time, which meant running code from a third-party host on every page that imports or exports a sheet.
export const loadXLSX = () => import('xlsx');
