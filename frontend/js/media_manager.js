/**
 * media_manager.js - Unified Media Manager for Timetable and Academic Calendar
 * Handles upload, replace, delete, preview, and fullscreen functionality.
 */

class MediaManager {
    constructor(config) {
        this.containerId = config.containerId;
        this.apiEndpoint = config.apiEndpoint;
        this.title = config.title;
        this.imagePath = null;
        this.currentScale = 1;
        this.isDragging = false;
        this.startX = 0;
        this.startY = 0;
        this.translateX = 0;
        this.translateY = 0;
        
        this.initDOM();
        this.loadMedia();
    }

    initDOM() {
        const container = document.getElementById(this.containerId);
        if (!container) return;

        // Hidden file input
        this.fileInputId = `${this.containerId}-file-input`;
        
        container.innerHTML = `
            <div class="media-manager-card" id="${this.containerId}-card">
                <input type="file" id="${this.fileInputId}" accept="image/png, image/jpeg, image/jpg, image/webp" style="display: none;">
                
                <div class="card-content">
                    <!-- Loading State -->
                    <div class="media-manager-loading" id="${this.containerId}-loading">
                        <div class="spinner"></div>
                        <p>Processing...</p>
                    </div>

                    <!-- Upload State -->
                    <div class="media-manager-upload-state" id="${this.containerId}-upload">
                        <i class="fas fa-cloud-upload-alt"></i>
                        <p>No ${this.title} available</p>
                        <button class="btn-upload" onclick="document.getElementById('${this.fileInputId}').click()">
                            <i class="fas fa-upload"></i> Upload ${this.title}
                        </button>
                        <p style="font-size: 0.75rem; color: #9CA3AF; margin-top: 8px;">Max 10MB (JPG, PNG, WEBP)</p>
                    </div>

                    <!-- View State -->
                    <div class="media-manager-view-state" id="${this.containerId}-view">
                        <img src="" alt="${this.title}" class="media-image-preview" id="${this.containerId}-img">
                        <div class="media-actions-overlay">
                            <div class="media-actions-left">
                                <button class="btn-media-action" onclick="document.getElementById('${this.fileInputId}').click()">
                                    <i class="fas fa-sync-alt"></i> Replace
                                </button>
                                <button class="btn-media-action delete" id="${this.containerId}-delete-btn">
                                    <i class="fas fa-trash-alt"></i> Delete
                                </button>
                            </div>
                            <div class="media-actions-right">
                                <button class="btn-media-action" id="${this.containerId}-fullscreen-btn">
                                    <i class="fas fa-expand"></i> View Full Screen
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;

        this.setupEventListeners();
    }

    setupEventListeners() {
        const fileInput = document.getElementById(this.fileInputId);
        if (fileInput) {
            fileInput.addEventListener('change', (e) => this.handleUpload(e));
        }

        const deleteBtn = document.getElementById(`${this.containerId}-delete-btn`);
        if (deleteBtn) {
            deleteBtn.addEventListener('click', () => this.handleDelete());
        }

        const fullscreenBtn = document.getElementById(`${this.containerId}-fullscreen-btn`);
        if (fullscreenBtn) {
            fullscreenBtn.addEventListener('click', () => this.openFullscreen());
        }
    }

    async loadMedia() {
        this.setLoading(true);
        try {
            const token = getToken();
            const response = await fetch(API_BASE + this.apiEndpoint, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const data = await response.json();
            
            // Expected format: data.timetable or data.calendar
            const mediaObj = data.timetable || data.calendar;
            
            if (mediaObj && mediaObj.image_path) {
                this.imagePath = mediaObj.image_path;
                this.updateUI(true);
            } else {
                this.imagePath = null;
                this.updateUI(false);
            }
        } catch (error) {
            console.error(`Failed to load ${this.title}:`, error);
            this.updateUI(false);
        } finally {
            this.setLoading(false);
        }
    }

    async handleUpload(event) {
        const file = event.target.files[0];
        if (!file) return;

        if (file.size > 10 * 1024 * 1024) {
            if (typeof showToast === 'function') {
                showToast('File too large. Maximum size is 10 MB.', 'error');
            } else {
                alert('File too large. Maximum size is 10 MB.');
            }
            return;
        }

        const formData = new FormData();
        formData.append('file', file);

        this.setLoading(true);
        try {
            const token = getToken();
            const response = await fetch(API_BASE + this.apiEndpoint, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${token}` },
                body: formData
            });
            const data = await response.json();
            
            if (response.ok) {
                const mediaObj = data.timetable || data.calendar;
                this.imagePath = mediaObj.image_path;
                this.updateUI(true);
                
                if (typeof showToast === 'function') {
                    showToast(`${this.title} uploaded successfully`, 'success');
                }
            } else {
                throw new Error(data.error || 'Upload failed');
            }
        } catch (error) {
            if (typeof showToast === 'function') {
                showToast(error.message, 'error');
            } else {
                alert(`Error uploading ${this.title}: ` + error.message);
            }
        } finally {
            this.setLoading(false);
            // Reset input
            document.getElementById(this.fileInputId).value = '';
        }
    }

    async handleDelete() {
        if (!confirm(`Are you sure you want to delete this ${this.title}?`)) return;

        this.setLoading(true);
        try {
            const token = getToken();
            const response = await fetch(API_BASE + this.apiEndpoint, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const data = await response.json();
            
            if (response.ok) {
                this.imagePath = null;
                this.updateUI(false);
                
                if (typeof showToast === 'function') {
                    showToast(`${this.title} deleted successfully`, 'success');
                }
            } else {
                throw new Error(data.error || 'Delete failed');
            }
        } catch (error) {
            if (typeof showToast === 'function') {
                showToast(error.message, 'error');
            } else {
                alert(`Error deleting ${this.title}: ` + error.message);
            }
        } finally {
            this.setLoading(false);
        }
    }

    updateUI(hasMedia) {
        const card = document.getElementById(`${this.containerId}-card`);
        const uploadState = document.getElementById(`${this.containerId}-upload`);
        const viewState = document.getElementById(`${this.containerId}-view`);
        const img = document.getElementById(`${this.containerId}-img`);

        if (hasMedia && this.imagePath) {
            card.classList.add('has-media');
            // Prevent cache by adding timestamp and authenticate with token
            const token = typeof getToken === 'function' ? getToken() : '';
            img.src = `${API_BASE.replace('/api', '')}${this.imagePath}?t=${new Date().getTime()}&token=${token}`;
            uploadState.style.display = 'none';
            viewState.style.display = 'block';
        } else {
            card.classList.remove('has-media');
            img.src = '';
            uploadState.style.display = 'flex';
            viewState.style.display = 'none';
        }
    }

    setLoading(isLoading) {
        const loadingEl = document.getElementById(`${this.containerId}-loading`);
        if (loadingEl) {
            if (isLoading) {
                loadingEl.classList.add('active');
            } else {
                loadingEl.classList.remove('active');
            }
        }
    }

    // --- Fullscreen & Zoom Logic (Unified Touch & Desktop) ---
    
    openFullscreen() {
        if (!this.imagePath) return;
        
        let modal = document.getElementById('unified-media-modal');
        if (!modal) {
            // Create modal if it doesn't exist
            modal = document.createElement('div');
            modal.id = 'unified-media-modal';
            modal.className = 'unified-fullscreen-modal';
            modal.innerHTML = `
                <div class="modal-toolbar">
                    <h3 class="modal-title" id="unified-modal-title">Media View</h3>
                    <div class="modal-controls">
                        <button class="btn-modal-control" id="modal-zoom-out" title="Zoom Out" aria-label="Zoom Out"><i class="fas fa-search-minus"></i></button>
                        <button class="btn-modal-control" id="modal-zoom-reset" title="Reset Zoom" aria-label="Reset Zoom"><i class="fas fa-compress"></i></button>
                        <button class="btn-modal-control" id="modal-zoom-in" title="Zoom In" aria-label="Zoom In"><i class="fas fa-search-plus"></i></button>
                        <button class="btn-modal-control close" id="modal-close" title="Close" aria-label="Close Viewer"><i class="fas fa-times"></i></button>
                    </div>
                </div>
                <div class="modal-image-container" id="modal-img-container" style="touch-action: none;">
                    <img id="unified-modal-img" class="modal-image" src="" alt="Fullscreen Media">
                </div>
            `;
            document.body.appendChild(modal);
            
            // Setup global modal events
            document.getElementById('modal-close').addEventListener('click', () => this.closeFullscreen());
            document.getElementById('modal-zoom-in').addEventListener('click', () => this.zoom(0.3));
            document.getElementById('modal-zoom-out').addEventListener('click', () => this.zoom(-0.3));
            document.getElementById('modal-zoom-reset').addEventListener('click', () => this.resetZoom());
            
            const imgContainer = document.getElementById('modal-img-container');
            const imgEl = document.getElementById('unified-modal-img');

            // Mouse Events
            imgContainer.addEventListener('mousedown', (e) => this.startDrag(e));
            window.addEventListener('mousemove', (e) => this.drag(e));
            window.addEventListener('mouseup', () => this.endDrag());

            // Wheel zoom
            imgContainer.addEventListener('wheel', (e) => {
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.2 : -0.2;
                this.zoom(delta);
            }, { passive: false });

            // Touch Events (Single finger Pan & Two finger Pinch Zoom)
            this.initialPinchDistance = null;
            this.initialPinchScale = 1;
            this.lastTapTime = 0;

            imgContainer.addEventListener('touchstart', (e) => {
                if (e.touches.length === 1) {
                    // Check for double tap
                    const now = Date.now();
                    if (now - this.lastTapTime < 300) {
                        e.preventDefault();
                        if (this.currentScale > 1.2) {
                            this.resetZoom();
                        } else {
                            this.currentScale = 2.5;
                            this.applyTransform();
                        }
                        this.lastTapTime = 0;
                        return;
                    }
                    this.lastTapTime = now;

                    // Single finger drag
                    if (this.currentScale > 1) {
                        this.isDragging = true;
                        this.startX = e.touches[0].clientX - this.translateX;
                        this.startY = e.touches[0].clientY - this.translateY;
                    }
                } else if (e.touches.length === 2) {
                    // Pinch to zoom start
                    this.isDragging = false;
                    const touch1 = e.touches[0];
                    const touch2 = e.touches[1];
                    this.initialPinchDistance = Math.hypot(touch2.clientX - touch1.clientX, touch2.clientY - touch1.clientY);
                    this.initialPinchScale = this.currentScale;
                }
            }, { passive: false });

            imgContainer.addEventListener('touchmove', (e) => {
                if (e.touches.length === 1 && this.isDragging) {
                    e.preventDefault();
                    this.translateX = e.touches[0].clientX - this.startX;
                    this.translateY = e.touches[0].clientY - this.startY;
                    this.applyTransform();
                } else if (e.touches.length === 2 && this.initialPinchDistance) {
                    e.preventDefault();
                    const touch1 = e.touches[0];
                    const touch2 = e.touches[1];
                    const currentDist = Math.hypot(touch2.clientX - touch1.clientX, touch2.clientY - touch1.clientY);
                    const scaleFactor = currentDist / this.initialPinchDistance;
                    this.currentScale = Math.max(0.5, Math.min(this.initialPinchScale * scaleFactor, 5));
                    this.applyTransform();
                }
            }, { passive: false });

            const touchEndHandler = (e) => {
                if (e.touches.length < 2) {
                    this.initialPinchDistance = null;
                }
                if (e.touches.length === 0) {
                    this.isDragging = false;
                }
            };
            imgContainer.addEventListener('touchend', touchEndHandler);
            imgContainer.addEventListener('touchcancel', touchEndHandler);

            // Escape key listener
            window.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    this.closeFullscreen();
                }
            });

            // Prevent default drag behavior on image
            imgEl.addEventListener('dragstart', e => e.preventDefault());
        }

        // Configure modal for current instance
        document.getElementById('unified-modal-title').textContent = this.title;
        const modalImg = document.getElementById('unified-modal-img');
        const token = typeof getToken === 'function' ? getToken() : '';
        modalImg.src = `${API_BASE.replace('/api', '')}${this.imagePath}?t=${new Date().getTime()}&token=${token}`;
        
        this.resetZoom();
        modal.classList.add('active');
        document.body.style.overflow = 'hidden'; // Prevent background scrolling
    }

    closeFullscreen() {
        const modal = document.getElementById('unified-media-modal');
        if (modal) {
            modal.classList.remove('active');
            document.body.style.overflow = '';
        }
    }

    zoom(delta) {
        this.currentScale = Math.max(0.5, Math.min(this.currentScale + delta, 5));
        if (this.currentScale <= 1) {
            this.translateX = 0;
            this.translateY = 0;
        }
        this.applyTransform();
    }

    resetZoom() {
        this.currentScale = 1;
        this.translateX = 0;
        this.translateY = 0;
        this.applyTransform();
    }

    startDrag(e) {
        if (this.currentScale <= 1) return; // Only allow drag when zoomed in
        this.isDragging = true;
        this.startX = e.clientX - this.translateX;
        this.startY = e.clientY - this.translateY;
    }

    drag(e) {
        if (!this.isDragging) return;
        e.preventDefault();
        this.translateX = e.clientX - this.startX;
        this.translateY = e.clientY - this.startY;
        this.applyTransform();
    }

    endDrag() {
        this.isDragging = false;
    }

    applyTransform() {
        const img = document.getElementById('unified-modal-img');
        if (img) {
            img.style.transform = `translate3d(${this.translateX}px, ${this.translateY}px, 0) scale(${this.currentScale})`;
        }
    }
}

// Ensure it is globally available
window.MediaManager = MediaManager;

