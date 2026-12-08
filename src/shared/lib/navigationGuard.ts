const eventName = "corecrm:before-navigation";
export function canNavigate(): boolean {
  return window.dispatchEvent(new Event(eventName, { cancelable: true }));
}
export function guardNavigation(confirmLeave: () => boolean): () => void {
  const handleNavigation = (event: Event) => {
    if (!confirmLeave()) event.preventDefault();
  };
  window.addEventListener(eventName, handleNavigation);
  return () => window.removeEventListener(eventName, handleNavigation);
}
