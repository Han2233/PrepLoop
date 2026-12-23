import bank from '../../../content/interview-bank.json';
import { publicBankSchema, type PublicCard } from './public-card';

export { publicCardSchema, type PublicCard } from './public-card';

export const publicCards: PublicCard[] = publicBankSchema.parse(bank);
