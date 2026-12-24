import { reportBootstrapError } from './polyfills';
import { initializePlatform } from './platform/bootstrap';

void initializePlatform().then(() => import('./main')).catch(reportBootstrapError);
