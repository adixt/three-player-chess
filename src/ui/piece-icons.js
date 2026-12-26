export const PIECE_SVG = {
  K: `
    <path class="piece-shape" d="M0-16 V-11 M-3-13.5 H3"/>
    <path class="piece-shape" d="M-8 11 H8 L9 6 C12 2 11-5 5-6 C2-6.5 1-4 0-3 C-1-4-2-6.5-5-6 C-11-5-12 2-9 6 Z"/>
    <path class="piece-shape" d="M-9 11 H9 V14 H-9 Z"/>
  `,
  Q: `
    <circle class="piece-shape" cx="-11" cy="-9" r="2"/>
    <circle class="piece-shape" cx="-5.5" cy="-12.5" r="2"/>
    <circle class="piece-shape" cx="0" cy="-14" r="2"/>
    <circle class="piece-shape" cx="5.5" cy="-12.5" r="2"/>
    <circle class="piece-shape" cx="11" cy="-9" r="2"/>
    <path class="piece-shape" d="M-9 10 L-11-7 L-5 1 L-5.5-10.5 L0 0 L5.5-10.5 L5 1 L11-7 L9 10 Z"/>
    <path class="piece-shape" d="M-10 10 H10 V14 H-10 Z"/>
  `,
  R: `
    <path class="piece-shape" d="M-9-11 H-5 V-7 H-2 V-11 H2 V-7 H5 V-11 H9 V-4 L6.5-1 V8 L9 11 V14 H-9 V11 L-6.5 8 V-1 L-9-4 Z"/>
  `,
  B: `
    <circle class="piece-shape" cx="0" cy="-13.5" r="2.2"/>
    <path class="piece-shape" d="M-7 10 C-9 2 -6-8 0-11 C6-8 9 2 7 10 Z"/>
    <path class="piece-shape" d="M-2.5-3.5 L2.5 1.5 M-9 10 H9 V14 H-9 Z"/>
  `,
  N: `
    <path class="piece-shape" d="M-8 11 C-8 3 -4-1 -2-4 L-7-3 L-9-7 L-2-12 L1-14 L2-10 C7-9 10-2 8 11 Z"/>
    <path class="piece-shape" d="M-10 11 H10 V14 H-10 Z"/>
  `,
  P: `
    <circle class="piece-shape" cx="0" cy="-7" r="4.8"/>
    <path class="piece-shape" d="M-5.5 10 C-5 3 -3 0 -2.5-2 H2.5 C3 0 5 3 5.5 10 Z"/>
    <path class="piece-shape" d="M-8 10 H8 V13.5 H-8 Z"/>
  `,
};
