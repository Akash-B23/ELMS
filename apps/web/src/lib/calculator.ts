export type CalculatorOperator = '+' | '-' | '*' | '/';

export function calculate(left: number, operator: CalculatorOperator, right: number): number {
  switch (operator) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '*':
      return left * right;
    case '/':
      if (right === 0) {
        throw new RangeError('Cannot divide by zero');
      }
      return left / right;
  }
}
