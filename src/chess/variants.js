export const DEAD_OWNER = 3;
export const RULE_VARIANTS = ['classic', 'dead-obstacles', 'sudden-death'];

export const VARIANT_LABELS = {
  classic: 'Klasyczny',
  'dead-obstacles': 'Martwe przeszkody',
  'sudden-death': 'Nagła śmierć',
};

export function isValidVariant(variant) {
  return RULE_VARIANTS.includes(variant);
}
