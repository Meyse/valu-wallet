// The view an in-app sheet (Sheet.js) blurs behind it: a redesigned root (onboarding, Home, ...) or a
// sheet screen gives its own root view. In a module of its own so a screen can give it without
// loading the sheet.
import {createContext} from 'react';

export const BackdropSourceContext = createContext(null);
