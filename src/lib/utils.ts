import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

const mergeClasses = extendTailwindMerge({
  extend: {
    theme: {
      text: ['heading', 'title', 'body', 'meta', 'caption'],
      radius: ['item', 'card'],
      shadow: ['card', 'raised', 'primary', 'popover'],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return mergeClasses(clsx(inputs));
}
