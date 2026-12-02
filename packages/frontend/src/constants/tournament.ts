import { SUPPORTED_BRACKET_TYPES } from '@tcg/shared';

export interface SelectOption {
  label: string;
  value: string | number;
  disable?: boolean;
}

export const BEST_OF_OPTIONS: SelectOption[] = [
  { label: 'BO1 (Single Game)', value: 1 },
  { label: 'BO3 (Best of 3)', value: 3 },
  { label: 'BO5 (Best of 5)', value: 5 },
];

const supported = new Set<string>(SUPPORTED_BRACKET_TYPES);

export const BRACKET_OPTIONS: SelectOption[] = [
  { label: 'Single Elimination', value: 'single_elimination', disable: false },
  { label: 'Double Elimination', value: 'double_elimination', disable: true },
  { label: 'Round Robin', value: 'round_robin', disable: false },
  { label: 'Swiss', value: 'swiss', disable: true },
  { label: 'Pool Play', value: 'pool_play', disable: true },
].map((option) => ({ ...option, disable: !supported.has(String(option.value)) }));
