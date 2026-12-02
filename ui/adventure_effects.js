export function drawExplosionEffect(ctx, assets, camera) {
    ctx.save();
    camera.apply(ctx, this.x, this.y);
    ctx.globalAlpha = Math.max(0, this.life);
    const size = this.radius * (2 - this.life);
    ctx.drawImage(assets.explosion, -size/2, -size/2, size, size);
    ctx.restore();
}

export function drawFloatingTextEffect(ctx, assets, camera) {
    ctx.save();
    camera.apply(ctx, this.x, this.y);
    ctx.globalAlpha = Math.max(0, Math.min(1, this.life / 0.35));
    ctx.font = 'bold 18px Orbitron';
    ctx.textAlign = 'center';
    ctx.fillStyle = this.color;
    String(this.text).split('\n').forEach((line, index) => ctx.fillText(line, 0, index * 22));
    ctx.restore();
}
