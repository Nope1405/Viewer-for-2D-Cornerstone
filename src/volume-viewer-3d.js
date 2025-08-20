/**
 * Cornerstone3D Volume Viewer Module
 * Manages 3D volume rendering for medical imaging
 */

import * as cornerstone from '@cornerstonejs/core';
import * as cornerstoneTools from '@cornerstonejs/tools';
import { volumeLoader, setVolumesForViewports, CONSTANTS } from '@cornerstonejs/core';
import { Enums } from '@cornerstonejs/core';
import {
    TrackballRotateTool,
    PanTool,
    ZoomTool,
} from '@cornerstonejs/tools';
const { ToolGroupManager, Enums: csToolsEnums } = cornerstoneTools;
const { MouseBindings } = csToolsEnums;

class Viewport {
    constructor(containerId, orientation) {
        this.container = document.getElementById(containerId);
        this.orientation = orientation;
        this.canvas = document.createElement('canvas');
        this.ctx = this.canvas.getContext('2d');
        this.label = this.createLabel();
        this.crosshairInfo = this.createCrosshairInfo();
        this.isMouseDown = false;
        this.lastMousePos = { x: 0, y: 0 };
        this.zoom = 1.0;
        this.windowLevel = { center: 50, width: 400 };

        this.container.innerHTML = '';
        this.container.appendChild(this.label);
        this.container.appendChild(this.crosshairInfo);
        this.container.appendChild(this.canvas);

        this.resize();
        window.addEventListener('resize', () => this.resize());
    }

    createLabel() {
        const label = document.createElement('div');
        label.className = 'viewport-label';
        label.textContent = this.orientation.toUpperCase();
        return label;
    }

    createCrosshairInfo() {
        const info = document.createElement('div');
        info.className = 'crosshair-info';
        info.textContent = '';
        return info;
    }

    resize() {
        const rect = this.container.getBoundingClientRect();
        this.canvas.width = rect.width;
        this.canvas.height = rect.height;
        this.drawPlaceholder();
    }

    drawPlaceholder() {
        const rect = this.canvas.getBoundingClientRect();
        const width = rect.width;
        const height = rect.height;

        const gradient = this.ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, width / 2);
        gradient.addColorStop(0, '#333333');
        gradient.addColorStop(0.5, '#666666');
        gradient.addColorStop(1, '#111111');
        this.ctx.fillStyle = gradient;
        this.ctx.fillRect(0, 0, width, height);
    }
}

class CrosshairController {
    constructor() {
        this.viewports = {
            'axial': new Viewport('axial-viewport', 'axial'),
            'sagittal': new Viewport('sagittal-viewport', 'sagittal'),
            'coronal': new Viewport('coronal-viewport', 'coronal')
        };
        this.volume = null;
        this.crosshairPosition = { x: 0, y: 0, z: 0 };
        this.activeTool = 'crosshair';
        this.syncCrosshairs = true;
        this.syncZoom = true;
        this.windowLevel = { center: 50, width: 400 };
        this.zoomLevel = 1.0;
        this.activeInteraction = 'crosshair'; // hoặc 'scroll'

        this.initialize();
    }

    initialize() {
        this.setupEventListeners();
        this.setupKeyboardShortcuts();
        this.loadDemoData();
    }

    setupEventListeners() {
        document.getElementById('dicom-file').addEventListener('change', this.handleFileUpload.bind(this));
        document.getElementById('sync-crosshairs').addEventListener('change', (e) => this.syncCrosshairs = e.target.checked);
        document.getElementById('sync-zoom').addEventListener('change', (e) => this.syncZoom = e.target.checked);
        document.getElementById('window-center').addEventListener('input', (e) => this.updateWindowLevel('center', parseFloat(e.target.value)));
        document.getElementById('window-width').addEventListener('input', (e) => this.updateWindowLevel('width', parseFloat(e.target.value)));
        document.getElementById('zoom-level').addEventListener('input', (e) => this.adjustZoom(e.target.value / 100));

        document.getElementById('reset-window-level').addEventListener('click', () => this.resetWindowLevel());
        document.getElementById('reset-camera').addEventListener('click', () => this.resetView());
        document.getElementById('fit-to-window').addEventListener('click', () => this.fitToWindow());
        
        document.getElementById('window-bone').addEventListener('click', () => this.setPreset('bone'));
        document.getElementById('window-soft-tissue').addEventListener('click', () => this.setPreset('soft_tissue'));
        document.getElementById('window-lung').addEventListener('click', () => this.setPreset('lung'));
        document.getElementById('window-brain').addEventListener('click', () => this.setPreset('brain'));
        document.getElementById('window-liver').addEventListener('click', () => this.setPreset('liver'));
        document.getElementById('window-mediastinum').addEventListener('click', () => this.setPreset('mediastinum'));

        document.querySelectorAll('.tool-btn').forEach(button => {
            button.addEventListener('click', () => this.setActiveTool(button.id.split('-')[0]));
        });

        for (const viewportId in this.viewports) {
            const viewport = this.viewports[viewportId];
            viewport.canvas.addEventListener('mousedown', (e) => this.handleMouseDown(viewportId, e));
            viewport.canvas.addEventListener('mousemove', (e) => this.handleMouseMove(viewportId, e));
            viewport.canvas.addEventListener('mouseup', (e) => this.handleMouseUp(viewportId, e));
            viewport.canvas.addEventListener('wheel', (e) => this.handleWheel(viewportId, e));
        }
        
        document.addEventListener('mouseup', (e) => {
            for (const viewportId in this.viewports) {
                this.viewports[viewportId].isMouseDown = false;
            }
        });

        document.getElementById('crosshair-mode-btn').addEventListener('click', () => {
            this.setActiveInteraction('crosshair');
        });
        document.getElementById('scroll-mode-btn').addEventListener('click', () => {
            this.setActiveInteraction('scroll');
        });
    }

    setupKeyboardShortcuts() {
        document.addEventListener('keydown', (e) => {
            switch (e.key.toLowerCase()) {
                case 'c': this.setActiveTool('crosshair'); break;
                case 'p': this.setActiveTool('pan'); break;
                case 'z': this.setActiveTool('zoom'); break;
                case 'w': this.setActiveTool('window'); break;
                case 'r': this.resetView(); break;
                case 'f': this.fitToWindow(); break;
            }
        });
    }
    
    handleFileUpload(event) {
        const files = event.target.files;
        if (files.length === 0) return;
        
        // This is a placeholder for actual DICOM loading logic.
        // In a real application, you would use a library like 'dicom-parser'
        // and 'cornerstone.js' to load and process the files.
        console.log(`Loading ${files.length} DICOM files...`);
        document.querySelectorAll('.loading-message').forEach(el => el.textContent = 'Processing files...');
        
        setTimeout(() => {
            const dimensions = { width: 512, height: 512, depth: files.length };
            this.volume = {
                metadata: {
                    patientName: 'John Doe',
                    studyDate: '2025-08-18',
                    modality: 'CT'
                },
                dimensions: dimensions,
                // Placeholder for pixel data
                pixelData: new Uint16Array(dimensions.width * dimensions.height * dimensions.depth)
            };
            this.crosshairPosition = {
                x: Math.floor(dimensions.width / 2),
                y: Math.floor(dimensions.height / 2),
                z: Math.floor(dimensions.depth / 2)
            };
            this.updateAllViewports();
            this.updateInfoPanel();
            document.querySelectorAll('.loading-message').forEach(el => el.style.display = 'none');
            
            // Re-render to show placeholder images
            this.updateAllViewports();
        }, 1000);
    }

    // --- Rendering and Viewport Logic (SỬA ĐỔI PHẦN NÀY) ---

    updateAllViewports() {
        for (const viewportId in this.viewports) {
            this.updateViewport(viewportId);
        }
        this.updateCrosshairInfo();
    }

    updateViewport(viewportId) {
        const viewport = this.viewports[viewportId];
        const { canvas, ctx } = viewport;
        const { width, height } = canvas;

        // Nếu chưa có volume thì vẽ placeholder
        if (!this.volume || !this.volume.pixelData) {
            viewport.drawPlaceholder();
            return;
        }

        // Vẽ lát cắt thực tế từ pixelData
        this.drawDicomSlice(viewportId, ctx, width, height);

        // Vẽ crosshair
        this.drawCrosshairs(viewportId, ctx, width, height);

        this.updateViewportInfo(viewportId);
    }

    // Hàm này thay thế drawSimulatedImage
    drawDicomSlice(viewportId, ctx, width, height) {
        const { pixelData, dimensions } = this.volume;
        const { center, width: ww } = this.windowLevel;

        let sliceIndex, getPixel;
        if (viewportId === 'axial') {
            sliceIndex = this.crosshairPosition.z;
            getPixel = (x, y) => sliceIndex * dimensions.width * dimensions.height + y * dimensions.width + x;
        } else if (viewportId === 'sagittal') {
            sliceIndex = this.crosshairPosition.x;
            // getPixel(z, y): z là trục ngang (canvas.width), y là trục dọc (canvas.height)
            getPixel = (z, y) => z * dimensions.width * dimensions.height + y * dimensions.width + sliceIndex;
        } else if (viewportId === 'coronal') {
            sliceIndex = this.crosshairPosition.y;
            getPixel = (x, z) => z * dimensions.width * dimensions.height + sliceIndex * dimensions.width + x;
        }

        const lower = center - ww / 2;
        const upper = center + ww / 2;
        const pan = viewportId && this.viewports[viewportId] ? this.viewports[viewportId].pan : { x: 0, y: 0 };
        const zoom = viewportId && this.viewports[viewportId] ? this.viewports[viewportId].zoom : 1.0;

        ctx.save();
        ctx.setTransform(zoom, 0, 0, zoom, pan.x, pan.y);
        const imageData = ctx.createImageData(width, height);
        const data = imageData.data;

        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                let value = 0;
                if (viewportId === 'axial') {
                    // x: width, y: height
                    let volX = Math.floor(x * dimensions.width / width);
                    let volY = Math.floor(y * dimensions.height / height);
                    value = pixelData[getPixel(volX, volY)] || 0;
                } else if (viewportId === 'sagittal') {
                    // x: depth (z), y: height (y)
                    let volZ = Math.floor(x * dimensions.depth / width);
                    let volY = Math.floor(y * dimensions.height / height);
                    value = pixelData[getPixel(volZ, volY)] || 0;
                } else if (viewportId === 'coronal') {
                    // x: width, y: depth (z)
                    let volX = Math.floor(x * dimensions.width / width);
                    let volZ = Math.floor(y * dimensions.depth / height);
                    value = pixelData[getPixel(volX, volZ)] || 0;
                }
                let gray = ((value - lower) / (upper - lower)) * 255;
                gray = Math.max(0, Math.min(255, gray));
                const idx = (y * width + x) * 4;
                data[idx] = data[idx + 1] = data[idx + 2] = gray;
                data[idx + 3] = 255;
            }
        }
        ctx.putImageData(imageData, 0, 0);
    }

    drawCrosshairs(viewportId, ctx, width, height) {
        if (!this.volume) return;

        // Tính vị trí crosshair đã chuẩn hóa
        const normX = this.crosshairPosition.x / (this.volume.dimensions.width - 1);
        const normY = this.crosshairPosition.y / (this.volume.dimensions.height - 1);
        const normZ = this.crosshairPosition.z / (this.volume.dimensions.depth - 1);

        ctx.save();
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 6]);

        // Axial: mặt phẳng XY, vẽ X (ngang, xanh lá), Y (dọc, đỏ)
        if (viewportId === 'axial') {
            // X (ngang): xanh lá
            ctx.strokeStyle = '#2ecc71';
            ctx.beginPath();
            ctx.moveTo(0, normY * height);
            ctx.lineTo(width, normY * height);
            ctx.stroke();

            // Y (dọc): đỏ
            ctx.strokeStyle = '#e74c3c';
            ctx.beginPath();
            ctx.moveTo(normX * width, 0);
            ctx.lineTo(normX * width, height);
            ctx.stroke();
        }
        // Sagittal: mặt phẳng YZ, vẽ Y (ngang, đỏ), Z (dọc, vàng)
        else if (viewportId === 'sagittal') {
            // Y (ngang): đỏ
            ctx.strokeStyle = '#e74c3c';
            ctx.beginPath();
            ctx.moveTo(0, normY * height);
            ctx.lineTo(width, normY * height);
            ctx.stroke();

            // Z (dọc): vàng
            ctx.strokeStyle = '#f1c40f';
            ctx.beginPath();
            ctx.moveTo(normZ * width, 0);
            ctx.lineTo(normZ * width, height);
            ctx.stroke();
        }
        // Coronal: mặt phẳng XZ, vẽ X (ngang, xanh lá), Z (dọc, vàng)
        else if (viewportId === 'coronal') {
            // X (ngang): xanh lá
            ctx.strokeStyle = '#2ecc71';
            ctx.beginPath();
            ctx.moveTo(0, normZ * height);
            ctx.lineTo(width, normZ * height);
            ctx.stroke();

            // Z (dọc): vàng
            ctx.strokeStyle = '#f1c40f';
            ctx.beginPath();
            ctx.moveTo(normX * width, 0);
            ctx.lineTo(normX * width, height);
            ctx.stroke();
        }

        // Giao điểm
        ctx.setLineDash([]);
        let cx = 0, cy = 0;
        if (viewportId === 'axial') {
            cx = normX * width;
            cy = normY * height;
        } else if (viewportId === 'sagittal') {
            cx = normZ * width;
            cy = normY * height;
        } else if (viewportId === 'coronal') {
            cx = normX * width;
            cy = normZ * height;
        }
        ctx.beginPath();
        ctx.arc(cx, cy, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.restore();
    }

    updateCrosshairFromMouse(viewportId, mousePos) {
        if (!this.volume) return;
        const viewport = this.viewports[viewportId];
        const rect = viewport.canvas.getBoundingClientRect();

        const normalizedX = mousePos.x / rect.width;
        const normalizedY = mousePos.y / rect.height;

        switch (viewportId) {
            case 'axial':
                this.crosshairPosition.x = Math.floor(normalizedX * (this.volume.dimensions.width - 1));
                this.crosshairPosition.y = Math.floor(normalizedY * (this.volume.dimensions.height - 1));
                break;
            case 'sagittal':
                this.crosshairPosition.z = Math.floor(normalizedX * (this.volume.dimensions.depth - 1));
                this.crosshairPosition.y = Math.floor(normalizedY * (this.volume.dimensions.height - 1));
                break;
            case 'coronal':
                this.crosshairPosition.x = Math.floor(normalizedX * (this.volume.dimensions.width - 1));
                this.crosshairPosition.z = Math.floor(normalizedY * (this.volume.dimensions.depth - 1));
                break;
        }

        this.clampCrosshairPosition();
        if (this.syncCrosshairs) {
            this.updateAllViewports();
        } else {
            this.updateViewport(viewportId);
        }
    }
    
    // --- Interaction Handlers ---

    handleMouseDown(viewportId, event) {
        const viewport = this.viewports[viewportId];
        if (!viewport || !this.volume) return;
        viewport.isMouseDown = true;
        viewport.lastMousePos = this.getMousePosition(event, viewport.canvas);

        if (this.activeInteraction === 'crosshair') {
            this.updateCrosshairFromMouse(viewportId, viewport.lastMousePos);
        }
    }

    handleMouseMove(viewportId, event) {
        const viewport = this.viewports[viewportId];
        if (!viewport || !this.volume) return;
        const mousePos = this.getMousePosition(event, viewport.canvas);

        if (viewport.isMouseDown && this.activeInteraction === 'crosshair') {
            this.updateCrosshairFromMouse(viewportId, mousePos);
        }
        viewport.lastMousePos = mousePos;
        this.updateAllCursors();
    }

    handleMouseUp(viewportId, event) {
        const viewport = this.viewports[viewportId];
        if (!viewport) return;
        viewport.isMouseDown = false;
    }

    handleWheel(viewportId, event) {
        event.preventDefault();
        if (!this.volume) return;
        if (this.activeInteraction === 'scroll') {
            const direction = event.deltaY > 0 ? 1 : -1;
            this.changeSlice(viewportId, direction);
        }
    }

    getMousePosition(event, canvas) {
        const rect = canvas.getBoundingClientRect();
        return {
            x: event.clientX - rect.left,
            y: event.clientY - rect.top
        };
    }

    changeSlice(viewportId, direction) {
        const dim = this.volume.dimensions;
        let newZ = this.crosshairPosition.z;
        let newX = this.crosshairPosition.x;
        let newY = this.crosshairPosition.y;

        switch (viewportId) {
            case 'axial':
                newZ = Math.max(0, Math.min(dim.depth - 1, newZ + direction));
                this.crosshairPosition.z = newZ;
                break;
            case 'sagittal':
                newX = Math.max(0, Math.min(dim.width - 1, newX + direction));
                this.crosshairPosition.x = newX;
                break;
            case 'coronal':
                newY = Math.max(0, Math.min(dim.height - 1, newY + direction));
                this.crosshairPosition.y = newY;
                break;
        }

        if (this.syncCrosshairs) {
            this.updateAllViewports();
        } else {
            this.updateViewport(viewportId);
            this.updateCrosshairInfo();
        }
    }

    handlePan(viewportId, currentPos, lastPos) {
        const viewport = this.viewports[viewportId];
        if (!viewport) return;
        viewport.pan.x += currentPos.x - lastPos.x;
        viewport.pan.y += currentPos.y - lastPos.y;
        this.updateViewport(viewportId);
    }
    
    handleZoomDrag(viewportId, currentPos, lastPos) {
        const viewport = this.viewports[viewportId];
        if (!viewport) return;
        const deltaY = currentPos.y - lastPos.y;
        let factor = 1 + (deltaY / 200); // Nhạy vừa phải
        factor = Math.max(0.9, Math.min(1.1, factor));
        viewport.zoom = Math.max(0.2, Math.min(5.0, viewport.zoom * factor));
        this.updateViewport(viewportId);
    }
    
    handleWindowLevelDrag(viewportId, currentPos, lastPos) {
        const deltaX = currentPos.x - lastPos.x;
        const deltaY = currentPos.y - lastPos.y;
        
        this.windowLevel.center += deltaX;
        this.windowLevel.width += deltaY;
        
        this.updateWindowLevel(this.windowLevel.center, this.windowLevel.width);
    }

    // --- Control Panel Logic ---

    setActiveTool(toolId) {
        this.activeTool = toolId;
        document.querySelectorAll('.tool-btn').forEach(btn => btn.classList.remove('active'));
        document.getElementById(`${toolId}-tool`).classList.add('active');
        this.updateAllCursors();
    }

    updateAllCursors() {
        const cursorMap = {
            'crosshair': 'crosshair',
            'pan': 'grab',
            'zoom': 'ns-resize',
            'window': 'ew-resize'
        };
        for (const viewportId in this.viewports) {
            this.viewports[viewportId].canvas.style.cursor = cursorMap[this.activeTool];
        }
    }

    updateWindowLevel(property, value) {
        if (property === 'center') {
            this.windowLevel.center = value;
            document.getElementById('window-center-value').textContent = Math.round(value);
        } else if (property === 'width') {
            this.windowLevel.width = value;
            document.getElementById('window-width-value').textContent = Math.round(value);
        }
        this.updateAllViewports();
    }
    
    setPreset(preset) {
        const presets = {
            'bone': { center: 400, width: 2000 },
            'soft_tissue': { center: 40, width: 400 },
            'lung': { center: -600, width: 1500 },
            'brain': { center: 40, width: 80 },
            'liver': { center: 60, width: 150 },
            'mediastinum': { center: 40, width: 400 }
        };
        const newPreset = presets[preset];
        if (newPreset) {
            this.windowLevel = { ...newPreset };
            document.getElementById('window-center').value = newPreset.center;
            document.getElementById('window-width').value = newPreset.width;
            this.updateWindowLevel('center', newPreset.center);
            this.updateWindowLevel('width', newPreset.width);
        }
    }

    resetWindowLevel() {
        this.windowLevel = { center: 50, width: 400 };
        document.getElementById('window-center').value = 50;
        document.getElementById('window-width').value = 400;
        this.updateWindowLevel('center', 50);
        this.updateWindowLevel('width', 400);
    }

    adjustZoom(factor) {
        if (this.syncZoom) {
            this.zoomLevel = Math.max(0.1, Math.min(10.0, this.zoomLevel * factor));
            document.getElementById('zoom-level').value = Math.round(this.zoomLevel * 100);
            document.getElementById('zoom-level-value').textContent = `${Math.round(this.zoomLevel * 100)}%`;
            this.updateAllViewports();
        }
    }

    resetView() {
        this.zoomLevel = 1.0;
        this.windowLevel = { center: 50, width: 400 };
        this.pan = { x: 0, y: 0 };
        document.getElementById('zoom-level').value = 100;
        document.getElementById('window-center').value = 50;
        document.getElementById('window-width').value = 400;
        this.updateWindowLevel('center', 50);
        this.updateWindowLevel('width', 400);
        this.updateAllViewports();
    }

    fitToWindow() {
        this.resetView(); // A simple way to "fit to window" is to just reset the view
    }

    // --- Info Panel Logic ---

    updateInfoPanel() {
        if (!this.volume) {
            document.getElementById('patient-name').textContent = '-';
            document.getElementById('study-date').textContent = '-';
            document.getElementById('modality').textContent = '-';
            document.getElementById('dimensions').textContent = '-';
            return;
        }

        const { metadata, dimensions } = this.volume;
        document.getElementById('patient-name').textContent = metadata.patientName;
        document.getElementById('study-date').textContent = metadata.studyDate;
        document.getElementById('modality').textContent = metadata.modality;
        document.getElementById('dimensions').textContent = `${dimensions.width}x${dimensions.height}x${dimensions.depth}`;
    }

    updateCrosshairInfo() {
        const { x, y, z } = this.crosshairPosition;
        document.getElementById('crosshair-position').textContent = `${x}, ${y}, ${z}`;

    }
    updateViewportInfo(viewportId) {
        const viewport = this.viewports[viewportId];
        // You can add more info here if needed
    }
    
    // --- Utility Functions ---

    clampCrosshairPosition() {
        if (!this.volume?.dimensions) return;
        
        const dim = this.volume.dimensions;
        this.crosshairPosition.x = Math.max(0, Math.min(dim.width - 1, this.crosshairPosition.x));
        this.crosshairPosition.y = Math.max(0, Math.min(dim.height - 1, this.crosshairPosition.y));
        this.crosshairPosition.z = Math.max(0, Math.min(dim.depth - 1, this.crosshairPosition.z));
    }

    loadDemoData() {
        // Automatically load some dummy data on page load
        this.volume = {
            metadata: {
                patientName: 'Demo Patient',
                studyDate: '2025-08-18',
                modality: 'CT'
            },
            dimensions: { width: 512, height: 512, depth: 256 },
            pixelData: new Uint16Array(512 * 512 * 256)
        };
        this.crosshairPosition = {
            x: Math.floor(512 / 2),
            y: Math.floor(512 / 2),
            z: Math.floor(256 / 2)
        };
        this.updateAllViewports();
        this.updateInfoPanel();
        document.querySelectorAll('.loading-message').forEach(el => el.style.display = 'none');
    }

    loadVolume(volume) {
        this.volume = volume;
        // Đặt crosshair ở giữa thể tích
        this.crosshairPosition = {
            x: Math.floor(volume.dimensions.width / 2),
            y: Math.floor(volume.dimensions.height / 2),
            z: Math.floor(volume.dimensions.depth / 2)
        };
        this.updateAllViewports();
        if (typeof this.updateInfoPanel === 'function') {
            this.updateInfoPanel();
        }
    }

    setActiveInteraction(mode) {
        this.activeInteraction = mode;
        // Cập nhật UI
        document.getElementById('crosshair-mode-btn').classList.toggle('active', mode === 'crosshair');
        document.getElementById('scroll-mode-btn').classList.toggle('active', mode === 'scroll');
    }
}

document.addEventListener('DOMContentLoaded', () => {
    new CrosshairController();
});
export default CrosshairController;