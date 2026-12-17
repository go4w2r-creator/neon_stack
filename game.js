/**
 * NEON STACK - HTML5 Arcade Game
 * Features: Web Audio API synth, particles, screen shake, perfect placement, Yandex Games SDK + localStorage fallback.
 */

// --- Yandex Games SDK Wrapper ---
let ysdkInstance = null;
let playerInstance = null;
let leaderboardInstance = null;

const YandexSDK = {
    async init() {
        try {
            if (typeof YaGames !== 'undefined') {
                ysdkInstance = await YaGames.init();
                console.log('Yandex Games SDK initialized successfully.');
                try {
                    playerInstance = await ysdkInstance.getPlayer({ scopes: false });
                } catch (e) {
                    console.warn('Yandex Player not authorized or error:', e);
                }
            } else {
                console.log('YaGames SDK not found. Using local fallback.');
            }
        } catch (e) {
            console.error('Failed to initialize Yandex Games SDK:', e);
        }
    },

    saveHighScore(score) {
        localStorage.setItem('neon_stack_best', score);
        if (ysdkInstance && playerInstance) {
            playerInstance.setData({ highscore: score }).catch(err => {
                console.warn('Cloud save failed:', err);
            });
        }
    },

    async loadHighScore() {
        let localBest = parseInt(localStorage.getItem('neon_stack_best') || '0', 10);
        if (ysdkInstance && playerInstance) {
            try {
                const data = await playerInstance.getData(['highscore']);
                if (data && data.highscore) {
                    const cloudBest = parseInt(data.highscore, 10);
                    if (cloudBest > localBest) {
                        localBest = cloudBest;
                        localStorage.setItem('neon_stack_best', localBest);
                    }
                }
            } catch (e) {
                console.warn('Cloud load failed:', e);
            }
        }
        return localBest;
    },

    showInterstitial() {
        if (ysdkInstance) {
            ysdkInstance.adv.showFullscreenAdv({
                callbacks: {
                    onClose: (wasShown) => {
                        console.log('Interstitial closed. Was shown:', wasShown);
                    },
                    onError: (error) => {
                        console.warn('Interstitial error:', error);
                    }
                }
            });
        }
    }
};

// --- Web Audio API Sound Synthesizer ---
class SoundManager {
    constructor() {
        this.enabled = true;
        this.ctx = null;
    }

    init() {
        if (!this.ctx) {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (AudioContext) {
                this.ctx = new AudioContext();
            }
        }
        if (this.ctx && this.ctx.state === 'suspended') {
            this.ctx.resume();
        }
    }

    playDrop(isPerfect) {
        if (!this.enabled || !this.ctx) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = isPerfect ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(isPerfect ? 660 : 300, now);
        osc.frequency.exponentialRampToValueAtTime(isPerfect ? 880 : 120, now + 0.15);

        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.15);

        osc.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(now);
        osc.stop(now + 0.15);
    }

    playPerfectCombo(comboCount) {
        if (!this.enabled || !this.ctx) return;
        const now = this.ctx.currentTime;
        const notes = [440, 554.37, 659.25, 880];
        const baseFreq = notes[Math.min(comboCount - 1, notes.length - 1)];

        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = 'square';
        osc.frequency.setValueAtTime(baseFreq, now);
        osc.frequency.setValueAtTime(baseFreq * 1.25, now + 0.08);

        gain.gain.setValueAtTime(0.2, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.25);

        osc.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(now);
        osc.stop(now + 0.25);
    }

    playGameOver() {
        if (!this.enabled || !this.ctx) return;
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.linearRampToValueAtTime(80, now + 0.4);

        gain.gain.setValueAtTime(0.3, now);
        gain.gain.linearRampToValueAtTime(0.01, now + 0.4);

        osc.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(now);
        osc.stop(now + 0.4);
    }
}

// --- Particle System ---
class Particle {
    constructor(x, y, color) {
        this.x = x;
        this.y = y;
        this.color = color;
        const angle = Math.random() * Math.PI * 2;
        const speed = 2 + Math.random() * 6;
        this.vx = Math.cos(angle) * speed;
        this.vy = Math.sin(angle) * speed;
        this.alpha = 1.0;
        this.decay = 0.02 + Math.random() * 0.03;
        this.size = 3 + Math.random() * 5;
    }

    update() {
        this.x += this.vx;
        this.y += this.vy;
        this.vy += 0.2; // gravity
        this.alpha -= this.decay;
    }

    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, this.alpha);
        ctx.fillStyle = this.color;
        ctx.shadowColor = this.color;
        ctx.shadowBlur = 10;
        ctx.fillRect(this.x - this.size / 2, this.y - this.size / 2, this.size, this.size);
        ctx.restore();
    }
}

// --- Game Engine ---
class NeonStackGame {
    constructor() {
        this.canvas = document.getElementById('gameCanvas');
        this.ctx = this.canvas.getContext('2d');
        this.sound = new SoundManager();

        this.score = 0;
        this.bestScore = 0;
        this.combo = 0;

        this.state = 'START'; // START, PLAYING, GAMEOVER
        this.stack = [];
        this.currentBlock = null;
        this.debris = [];
        this.particles = [];

        this.cameraY = 0;
        this.targetCameraY = 0;

        this.blockHeight = 30;
        this.baseWidth = 180;
        this.currentWidth = this.baseWidth;
        this.speed = 3;
        this.direction = 1;

        this.shakeTime = 0;
        this.shakeIntensity = 0;

        this.colors = [
            '#00f3ff', // Cyan
            '#ff007f', // Pink
            '#ffea00', // Yellow
            '#00ff66', // Green
            '#9d00ff'  // Purple
        ];

        this.initResize();
        this.initListeners();
        this.loadBestScore();
    }

    async loadBestScore() {
        await YandexSDK.init();
        this.bestScore = await YandexSDK.loadHighScore();
        document.getElementById('best-score').textContent = this.bestScore;
    }

    initResize() {
        const resize = () => {
            this.width = window.innerWidth;
            this.height = window.innerHeight;
            this.canvas.width = this.width * window.devicePixelRatio;
            this.canvas.height = this.height * window.devicePixelRatio;
            this.ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
        };
        window.addEventListener('resize', resize);
        resize();
    }

    initListeners() {
        const handleAction = (e) => {
            if (e.target.tagName === 'BUTTON' || e.target.closest('#ui-header')) return;
            e.preventDefault();
            this.sound.init();

            if (this.state === 'START') {
                this.startGame();
            } else if (this.state === 'PLAYING') {
                this.dropBlock();
            } else if (this.state === 'GAMEOVER') {
                // Handled by button
            }
        };

        window.addEventListener('pointerdown', handleAction);
        window.addEventListener('keydown', (e) => {
            if (e.code === 'Space' || e.code === 'ArrowUp') {
                handleAction(e);
            }
        });

        document.getElementById('start-btn').addEventListener('click', () => {
            this.sound.init();
            this.startGame();
        });

        document.getElementById('restart-btn').addEventListener('click', () => {
            this.sound.init();
            this.restartGame();
        });

        const soundBtn = document.getElementById('sound-btn');
        soundBtn.addEventListener('click', () => {
            this.sound.enabled = !this.sound.enabled;
            soundBtn.textContent = this.sound.enabled ? '🔊' : '🔇';
        });
    }

    startGame() {
        document.getElementById('start-screen').classList.add('hidden');
        this.restartGame();
    }

    restartGame() {
        document.getElementById('gameover-screen').classList.add('hidden');
        this.score = 0;
        this.combo = 0;
        this.currentWidth = this.baseWidth;
        this.speed = 3;
        this.stack = [];
        this.debris = [];
        this.particles = [];
        this.cameraY = 0;
        this.targetCameraY = 0;

        document.getElementById('current-score').textContent = '0';

        // Create base block
        const startX = (this.width - this.baseWidth) / 2;
        const startY = this.height - 150;
        this.stack.push({
            x: startX,
            y: startY,
            width: this.baseWidth,
            height: this.blockHeight,
            color: this.colors[0]
        });

        this.spawnBlock();
        this.state = 'PLAYING';
    }

    spawnBlock() {
        const topBlock = this.stack[this.stack.length - 1];
        const nextY = topBlock.y - this.blockHeight;
        const color = this.colors[this.stack.length % this.colors.length];

        // Direction alternating or random start
        this.direction = Math.random() > 0.5 ? 1 : -1;
        const startX = this.direction === 1 ? -this.currentWidth : this.width;

        this.currentBlock = {
            x: startX,
            y: nextY,
            width: this.currentWidth,
            height: this.blockHeight,
            color: color
        };

        // Increase speed slightly with height
        this.speed = 3 + Math.floor(this.stack.length / 5) * 0.5;
    }

    dropBlock() {
        if (!this.currentBlock) return;
        const topBlock = this.stack[this.stack.length - 1];
        const cb = this.currentBlock;

        const diff = cb.x - topBlock.x;
        const absDiff = Math.abs(diff);

        // Check if completely missed
        if (absDiff >= cb.width) {
            this.sound.playGameOver();
            this.triggerScreenShake(20, 400);
            this.gameOver();
            return;
        }

        // Perfect placement check (within 3px tolerance)
        const isPerfect = absDiff <= 3;
        let newWidth = cb.width;
        let newX = cb.x;

        if (isPerfect) {
            newX = topBlock.x;
            this.combo++;
            this.score += 2 + Math.min(this.combo, 5);
            this.sound.playPerfectCombo(this.combo);
            this.showComboPopup(`PERFECT! x${this.combo}`);
            this.createParticles(newX + newWidth / 2, cb.y, cb.color, 25);
            this.triggerScreenShake(8, 200);

            // Reward: widen block slightly every 5 perfects
            if (this.combo % 5 === 0 && this.currentWidth < this.baseWidth) {
                this.currentWidth = Math.min(this.baseWidth, this.currentWidth + 10);
            }
        } else {
            this.combo = 0;
            this.score += 1;
            this.sound.playDrop(false);
            this.triggerScreenShake(5, 150);
            this.createParticles(cb.x + cb.width / 2, cb.y, cb.color, 10);

            // Cut block
            newWidth = cb.width - absDiff;
            if (diff > 0) {
                newX = topBlock.x + diff;
                // Debris falling right
                this.debris.push({
                    x: topBlock.x + topBlock.width,
                    y: cb.y,
                    width: absDiff,
                    height: cb.height,
                    vx: 2 + Math.random() * 2,
                    vy: -2,
                    color: cb.color,
                    alpha: 1.0
                });
            } else {
                newX = topBlock.x;
                // Debris falling left
                this.debris.push({
                    x: cb.x,
                    y: cb.y,
                    width: absDiff,
                    height: cb.height,
                    vx: -(2 + Math.random() * 2),
                    vy: -2,
                    color: cb.color,
                    alpha: 1.0
                });
            }
            this.currentWidth = newWidth;
        }

        // Add placed block to stack
        this.stack.push({
            x: newX,
            y: cb.y,
            width: newWidth,
            height: this.blockHeight,
            color: cb.color
        });

        document.getElementById('current-score').textContent = this.score;

        // Camera scroll if tower grows high
        if (this.stack.length > 6) {
            this.targetCameraY = (this.stack.length - 6) * this.blockHeight;
        }

        this.spawnBlock();
    }

    gameOver() {
        this.state = 'GAMEOVER';
        if (this.score > this.bestScore) {
            this.bestScore = this.score;
            YandexSDK.saveHighScore(this.bestScore);
        }

        document.getElementById('final-score').textContent = this.score;
        document.getElementById('final-best').textContent = this.bestScore;
        document.getElementById('best-score').textContent = this.bestScore;
        document.getElementById('gameover-screen').classList.remove('hidden');

        // Show Yandex interstitial ad on game over occasionally
        if (Math.random() < 0.5) {
            YandexSDK.showInterstitial();
        }
    }

    triggerScreenShake(intensity, duration) {
        this.shakeIntensity = intensity;
        this.shakeTime = Date.now() + duration;
    }

    showComboPopup(text) {
        const popup = document.getElementById('combo-popup');
        popup.textContent = text;
        popup.classList.add('show');
        setTimeout(() => {
            popup.classList.remove('show');
        }, 600);
    }

    createParticles(x, y, color, count) {
        for (let i = 0; i < count; i++) {
            this.particles.push(new Particle(x, y, color));
        }
    }

    update() {
        // Smooth camera scrolling
        if (this.cameraY < this.targetCameraY) {
            this.cameraY += (this.targetCameraY - this.cameraY) * 0.1;
        }

        // Update current moving block
        if (this.state === 'PLAYING' && this.currentBlock) {
            const cb = this.currentBlock;
            cb.x += this.speed * this.direction;

            const margin = 50;
            if (cb.x + cb.width > this.width + margin) {
                this.direction = -1;
            } else if (cb.x < -margin) {
                this.direction = 1;
            }
        }

        // Update debris
        for (let i = this.debris.length - 1; i >= 0; i--) {
            const d = this.debris[i];
            d.x += d.vx;
            d.y += d.vy;
            d.vy += 0.5; // gravity
            d.alpha -= 0.02;
            if (d.alpha <= 0 || d.y > this.height + 200) {
                this.debris.splice(i, 1);
            }
        }

        // Update particles
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.update();
            if (p.alpha <= 0) {
                this.particles.splice(i, 1);
            }
        }
    }

    draw() {
        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.width, this.height);

        ctx.save();

        // Apply screen shake
        if (Date.now() < this.shakeTime) {
            const offsetX = (Math.random() - 0.5) * this.shakeIntensity;
            const offsetY = (Math.random() - 0.5) * this.shakeIntensity;
            ctx.translate(offsetX, offsetY);
        }

        // Apply camera scroll translation
        ctx.translate(0, this.cameraY);

        // Draw background grid lines / cyberpunk vibe
        ctx.strokeStyle = 'rgba(0, 243, 255, 0.03)';
        ctx.lineWidth = 1;
        const gridSize = 40;
        for (let x = 0; x < this.width; x += gridSize) {
            ctx.beginPath();
            ctx.moveTo(x, -this.cameraY);
            ctx.lineTo(x, this.height - this.cameraY);
            ctx.stroke();
        }

        // Draw stacked blocks
        for (let i = 0; i < this.stack.length; i++) {
            const b = this.stack[i];
            this.drawBlock(ctx, b, i === this.stack.length - 1);
        }

        // Draw current moving block
        if (this.state === 'PLAYING' && this.currentBlock) {
            this.drawBlock(ctx, this.currentBlock, true);
        }

        // Draw debris
        for (const d of this.debris) {
            ctx.save();
            ctx.globalAlpha = Math.max(0, d.alpha);
            ctx.fillStyle = d.color;
            ctx.shadowColor = d.color;
            ctx.shadowBlur = 15;
            ctx.fillRect(d.x, d.y, d.width, d.height);
            ctx.restore();
        }

        // Draw particles
        for (const p of this.particles) {
            p.draw(ctx);
        }

        ctx.restore();
    }

    drawBlock(ctx, block, isGlow) {
        ctx.save();
        ctx.fillStyle = block.color;
        if (isGlow) {
            ctx.shadowColor = block.color;
            ctx.shadowBlur = 20;
        } else {
            ctx.shadowColor = block.color;
            ctx.shadowBlur = 8;
        }

        // Rounded neon block style
        const radius = 6;
        ctx.beginPath();
        ctx.roundRect(block.x, block.y, block.width, block.height, [radius]);
        ctx.fill();

        // Inner highlight for 3D neon look
        ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.fillRect(block.x + 4, block.y + 3, block.width - 8, 4);

        ctx.restore();
    }

    loop() {
        this.update();
        this.draw();
        requestAnimationFrame(() => this.loop());
    }
}

// Start game on load
window.addEventListener('load', () => {
    window.game = new NeonStackGame();
    window.game.loop();
});
