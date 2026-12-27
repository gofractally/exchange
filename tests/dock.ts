const told = new Set<(visible: boolean) => void>();
export const dockSays = { visible: true, told, say(now: boolean) {
    this.visible = now;
    for (const handler of [...told]) handler(now);
}};
export const dock = {
    visible: () => dockSays.visible,
    onVisibility: (handler: (visible: boolean) => void) => {
        told.add(handler);
        return () => void told.delete(handler);
    },
};
