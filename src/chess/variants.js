export const DEAD_OWNER = 3;
export const RULE_VARIANTS = ['classic', 'dead-obstacles', 'sudden-death', 'capture-king'];

export const VARIANT_LABELS = {
  classic: 'Klasyczny',
  'dead-obstacles': 'Martwe przeszkody',
  'sudden-death': 'Nagła śmierć',
  'capture-king': 'Polowanie na króla',
};

export function isValidVariant(variant) {
  return RULE_VARIANTS.includes(variant);
}
