import './styles.css';
import VolumeViewer from './volume-viewer-3d.js';
import DicomLoader from './dicom-loader.js';

class MedicalImagingApp {
    constructor() {
        this.viewer = null;
        this.dicomLoader = null;
        this.isInitialized = false;
    }

    async init() {
        try {
            this.showAppLoading();

            this.viewer = new VolumeViewer();
            this.dicomLoader = new DicomLoader();

            this.setupEventListeners();

            this.hideAppLoading();
            this.isInitialized = true;
            this.showSuccessMessage('2D Slice Viewer loaded. Upload DICOM files to begin.');
        } catch (error) {
            console.error('Error initializing application:', error);
            this.showErrorMessage(`Failed to initialize 2D application: ${error.message}`);
        }
    }

    setupEventListeners() {
        document.getElementById('dicom-file')?.addEventListener('change', (e) => {
            this.handleFileUpload(e);
        });

        // Window/level sliders
        document.getElementById('window-center-slider')?.addEventListener('input', (e) => {
            const center = parseFloat(e.target.value);
            const width = parseFloat(document.getElementById('window-width-slider')?.value || 400);
            this.viewer?.updateWindowLevel('center', center);
            this.updateWindowLevelSliders(width, center);
        });

        document.getElementById('window-width-slider')?.addEventListener('input', (e) => {
            const width = parseFloat(e.target.value);
            const center = parseFloat(document.getElementById('window-center-slider')?.value || 50);
            this.viewer?.updateWindowLevel('width', width);
            this.updateWindowLevelSliders(width, center);
        });

        // Reset crosshair
        document.getElementById('reset-crosshair')?.addEventListener('click', () => {
            this.viewer?.resetView();
            this.showSuccessMessage('Crosshair reset to center');
        });

        // Reset window/level
        document.getElementById('reset-window-level')?.addEventListener('click', () => {
            this.viewer?.resetWindowLevel();
            this.updateWindowLevelSliders(400, 50);
            this.showSuccessMessage('Window level reset to default');
        });
    }

    async handleFileUpload(event) {
        const files = event.target.files;
        if (!files || files.length < 1) {
            this.showErrorMessage('Please upload at least 1 DICOM file.');
            return;
        }

        try {
            this.showLoadingMessage('Processing DICOM files...');
            
            // Load DICOM files as image stack
            const imageStack = await this.dicomLoader.loadMultipleDicomFiles(files);

            if (!imageStack || imageStack.length === 0) {
                throw new Error('No valid DICOM slices loaded.');
            }

            // Load volume into the crosshair viewer
            await this.viewer.loadVolume(imageStack);

            this.showSuccessMessage(`Loaded ${imageStack.length} slices for crosshair viewing`);
        } catch (error) {
            console.error('File upload error:', error);
            this.showErrorMessage(`Failed to load DICOM files: ${error.message}`);
        }
    }

    updateWindowLevelSliders(width, center) {
        const centerSlider = document.getElementById('window-center-slider');
        const widthSlider = document.getElementById('window-width-slider');
        const centerDisplay = document.getElementById('window-center-value');
        const widthDisplay = document.getElementById('window-width-value');
        if (centerSlider) centerSlider.value = center;
        if (widthSlider) widthSlider.value = width;
        if (centerDisplay) centerDisplay.textContent = center.toString();
        if (widthDisplay) widthDisplay.textContent = width.toString();
    }

    // --- UI message helpers ---
    showLoadingMessage(msg) { this.showMessage(msg, 'loading'); }
    showSuccessMessage(msg) { this.showMessage(msg, 'success'); }
    showErrorMessage(msg) { this.showMessage(msg, 'error'); }

    showMessage(message, type = 'info') {
        document.querySelector('.app-message')?.remove();
        const el = document.createElement('div');
        el.className = `app-message ${type}`;
        el.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            padding: 1rem 1.5rem;
            border-radius: 6px;
            color: white;
            font-size: 0.9rem;
            z-index: 2000;
            max-width: 300px;
            box-shadow: 0 4px 12px rgba(0,0,0,0.15);`;
        el.textContent = message;
        if (type === 'loading') {
            el.innerHTML = `<div style="display: flex; align-items: center; gap: 0.5rem;">
                                <div class="loading-spinner" style="width: 16px; height: 16px;"></div>
                                ${message}
                            </div>`;
            el.style.backgroundColor = '#3498db';
        } else if (type === 'success') {
            el.style.backgroundColor = '#27ae60';
        } else if (type === 'error') {
            el.style.backgroundColor = '#e74c3c';
        }
        document.body.appendChild(el);
        setTimeout(() => el.remove(), type === 'error' ? 5000 : 3000);
    }

    showAppLoading() {
        const el = document.createElement('div');
        el.id = 'app-loading';
        el.style.cssText = `
            position: fixed;
            top: 0; left: 0;
            width: 100%; height: 100%;
            background: rgba(255, 255, 255, 0.9);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 3000;`;
        el.innerHTML = `
            <div style="text-align: center;">
                <div class="loading-spinner" style="margin: 0 auto 1rem; width: 40px; height: 40px;"></div>
                <p style="color: #667eea; font-size: 1.1rem; font-weight: 500;">Initializing Medical Imaging Tool...</p>
            </div>`;
        document.body.appendChild(el);
    }

    hideAppLoading() {
        document.getElementById('app-loading')?.remove();
    }

    destroy() {
        this.viewer?.destroy?.();
        this.viewer = null;
        this.dicomLoader = null;
        this.isInitialized = false;
        console.log('App destroyed');
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    try {
        window.medicalApp = new MedicalImagingApp();
        await window.medicalApp.init();
    } catch (err) {
        console.error('Initialization failed:', err);
    }
});
