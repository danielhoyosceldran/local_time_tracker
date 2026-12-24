import { modalEnter, modalLeave } from './modal-motion';

describe('modal motion', () => {
  function modal() {
    const node = document.createElement('div');
    node.innerHTML = '<div class="tt-backdrop"></div><div class="tt-modal"></div>';
    return node;
  }

  it('does not animate a modal opened or closed from the keyboard', () => {
    dispatchEvent(new KeyboardEvent('keydown'));
    const node = modal();
    const complete = jasmine.createSpy('animationComplete');

    modalEnter({ target: node, animationComplete: complete });
    modalLeave({ target: node, animationComplete: complete });

    expect(complete).toHaveBeenCalledTimes(2);
    expect(node.querySelector('.tt-modal')!.hasAttribute('data-settled')).toBeTrue();
  });

  it('animates after a pointer and stops taking clicks while leaving', () => {
    dispatchEvent(new PointerEvent('pointerdown'));
    const node = modal();
    const complete = jasmine.createSpy('animationComplete');

    modalLeave({ target: node, animationComplete: complete });

    expect(complete).not.toHaveBeenCalled();
    expect(node.inert).toBeTrue();
  });
});
