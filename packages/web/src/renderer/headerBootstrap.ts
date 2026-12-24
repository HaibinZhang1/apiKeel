import { reportBootstrapError } from './polyfills';
import { initializePlatform } from './platform/bootstrap';

void initializePlatform().then(() => import('./pages/appWorkbench/header/header')).catch(reportBootstrapError);
