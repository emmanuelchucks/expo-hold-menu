export const useKeyboardController = () => ({
  enabled: true,
  setEnabled: () => {},
});
export const KeyboardController = {
  isVisible: () => false,
  dismiss: async () => {},
};
export const KeyboardEvents = {
  addListener: () => ({ remove: () => {} }),
};
