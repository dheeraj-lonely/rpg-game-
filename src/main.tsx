import React from 'react';
import { createRoot } from 'react-dom/client';
import ShadowDuel from './ShadowDuel';
import './index.css';

const root = createRoot(document.getElementById('root')!);
root.render(
  <React.StrictMode>
    <ShadowDuel />
  </React.StrictMode>
);
