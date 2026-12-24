// Whether this version of the app may sell electricity (ENA units and Disco tokens) and bills (airtime, data, TV...).
// Apple must be told before an app starts selling something new (guideline 2.3.1), so 1.0 can't,
// even after the website can. To add it: set true, raise the version, and submit that version.
export const SELLS_UNITS = false;
