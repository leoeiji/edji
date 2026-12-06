import { chatGptDeps } from './chatgptDeps';
import { providerModels, type CreateModel } from './providers';

/** The app's [CreateModel]: every provider, with the real ChatGPT sign-in behind it (ADR 0022). */
export const createModel: CreateModel = providerModels(chatGptDeps);
