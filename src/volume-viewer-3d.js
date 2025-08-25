/**
 * 3D Volume Viewer with Crosshair functionality
 * Implements multi-planar reconstruction (MPR) for DICOM stack visualization
 */


import * as cornerstone from '@cornerstonejs/core';
import * as cornerstoneTools from '@cornerstonejs/tools';
import * as cornerstoneDICOMImageLoader from '@cornerstonejs/dicom-image-loader';
import dicomParser from 'dicom-parser';

class VolumeViewer {
    setActiveTool(toolName) {
        const group = cornerstoneTools.ToolGroupManager.getToolGroup('crosshairGroup');
        if (!group) return;
        // Deactivate both tools first
        group.setToolPassive(cornerstoneTools.CrosshairsTool.toolName);
        group.setToolPassive(cornerstoneTools.StackScrollTool.toolName);
        // Activate the selected tool
        if (toolName === 'crosshair') {
            group.setToolActive(cornerstoneTools.CrosshairsTool.toolName, {
                bindings: [{ mouseButton: cornerstoneTools.Enums.MouseBindings.Primary }]
            });
        } else if (toolName === 'scroll') {
            group.setToolActive(cornerstoneTools.StackScrollTool.toolName, {
                    bindings: [{ mouseButton: cornerstoneTools.Enums.MouseBindings.Primary }]
            });
        }
        this.updateToolButtons(toolName);
    }

    updateToolButtons(activeTool) {
        // Update UI button states for .tool-btn
        const crosshairBtn = document.getElementById('crosshair-mode-btn');
        const scrollBtn = document.getElementById('scroll-mode-btn');
        if (crosshairBtn) crosshairBtn.classList.toggle('active', activeTool === 'crosshair');
        if (scrollBtn) scrollBtn.classList.toggle('active', activeTool === 'scroll');
    }
    constructor() {
        this.renderingEngine = null;
        this.volume = null;
        this.viewports = [];
        this.crosshairPosition = [0, 0, 0];
        this.viewportIds = {
            axial: 'axial-viewport',
            sagittal: 'sagittal-viewport',
            coronal: 'coronal-viewport'
        };
        this.isInitialized = false;
        this.init();
    }

    async init() {
        try {
            // Initialize Cornerstone core and tools
            await cornerstone.init();
            await cornerstoneTools.init();

            // Add tools (không add PanTool, không add WindowLevelTool)
            cornerstoneTools.addTool(cornerstoneTools.CrosshairsTool);
            cornerstoneTools.addTool(cornerstoneTools.StackScrollTool);
            cornerstoneTools.addTool(cornerstoneTools.ZoomTool);

            // Create rendering engine
            this.renderingEngine = new cornerstone.RenderingEngine('mprRenderingEngine');
            this.createViewportElements();
            this.setupViewports();
            this.setupTools();
            this.setupEventListeners();
            this.isInitialized = true;
        } catch (e) {
            console.error('Failed to initialize VolumeViewer:', e);
        }
    }

    createViewportElements() {
        // Không tạo động nữa, chỉ lấy các phần tử đã có sẵn trong index.html
        // (axial-viewport, sagittal-viewport, coronal-viewport, crosshair-coords, pixel-value, slice-info)
    }

    setupViewports() {
        const specs = [
            {
                viewportId: this.viewportIds.axial,
                type: cornerstone.Enums.ViewportType.ORTHOGRAPHIC,
                element: document.getElementById('axial-viewport'),
                defaultOptions: { orientation: cornerstone.Enums.OrientationAxis.AXIAL }
            },
            {
                viewportId: this.viewportIds.sagittal,
                type: cornerstone.Enums.ViewportType.ORTHOGRAPHIC,
                element: document.getElementById('sagittal-viewport'),
                defaultOptions: { orientation: cornerstone.Enums.OrientationAxis.SAGITTAL }
            },
            {
                viewportId: this.viewportIds.coronal,
                type: cornerstone.Enums.ViewportType.ORTHOGRAPHIC,
                element: document.getElementById('coronal-viewport'),
                defaultOptions: { orientation: cornerstone.Enums.OrientationAxis.CORONAL }
            }
        ];
        this.renderingEngine.setViewports(specs);
        this.viewports = [
            this.renderingEngine.getViewport(this.viewportIds.axial),
            this.renderingEngine.getViewport(this.viewportIds.sagittal),
            this.renderingEngine.getViewport(this.viewportIds.coronal)
        ];
    }

    setupTools() {
        const group = cornerstoneTools.ToolGroupManager.createToolGroup('crosshairGroup');
        if (!group) return;
        group.addTool(cornerstoneTools.CrosshairsTool.toolName);
        group.addTool(cornerstoneTools.StackScrollTool.toolName);
        group.addTool(cornerstoneTools.ZoomTool.toolName);
        group.setToolActive(cornerstoneTools.CrosshairsTool.toolName, {
            bindings: [{ mouseButton: cornerstoneTools.Enums.MouseBindings.Primary }]
        });
        group.setToolPassive(cornerstoneTools.StackScrollTool.toolName);
        group.setToolPassive(cornerstoneTools.ZoomTool.toolName, {
            bindings: [{ mouseButton: cornerstoneTools.Enums.MouseBindings.Secondary }]
        });
        Object.values(this.viewportIds).forEach(id => {
            group.addViewport(id, 'mprRenderingEngine');
        });
    }

    setupEventListeners() {
        cornerstone.eventTarget.addEventListener(
            cornerstoneTools.Enums.Events.CROSSHAIRS_MOVED,
            this.handleCrosshairMoved.bind(this)
        );

        // Tool mode buttons
        const crosshairBtn = document.getElementById('crosshair-mode-btn');
        const scrollBtn = document.getElementById('scroll-mode-btn');
        const zoomSlider = document.getElementById('zoom-level');
        const resetViewBtn = document.getElementById('reset-camera');

        if (crosshairBtn) {
            crosshairBtn.addEventListener('click', () => this.setActiveTool('crosshair'));
        }
        if (scrollBtn) {
            scrollBtn.addEventListener('click', () => this.setActiveTool('scroll'));
        }
        // Zoom slider
        if (zoomSlider) {
            zoomSlider.addEventListener('input', (e) => {
                const value = parseInt(e.target.value, 10) / 100;
                this.setZoom(value);
            });
        }
        // Reset view
        if (resetViewBtn) {
            resetViewBtn.addEventListener('click', () => this.resetView());
        }
    }

    async loadVolume(imageStack) {
        if (!imageStack || imageStack.length === 0) throw new Error('No DICOM slices');
        const imageIds = imageStack.map(item => item.imageId);
        const volumeId = 'mprVolume';
        const volume = await cornerstone.volumeLoader.createAndCacheVolume(volumeId, { imageIds });
        this.volume = volume;
        await volume.load();
        await this.setVolumeOnViewports(volumeId);
        this.setCrosshairToCenter();
        this.renderViewports();
        return true;
    }

    async setVolumeOnViewports(volumeId) {
        await Promise.all(this.viewports.map(async (vp) => {
            await vp.setVolumes([{ volumeId }]);
        }));
    }

    setCrosshairToCenter() {
        if (!this.volume) return;
        const { dimensions } = this.volume;
        const center = [
            Math.floor(dimensions[0] / 2),
            Math.floor(dimensions[1] / 2),
            Math.floor(dimensions[2] / 2)
        ];
        this.crosshairPosition = center;
        this.updateCrosshairPosition(center);
    }

    updateCrosshairPosition(position) {
        this.crosshairPosition = position;
        const coordsElement = document.getElementById('crosshair-coords');
        if (coordsElement) {
            coordsElement.textContent = `Position: (${position[0]}, ${position[1]}, ${position[2]})`;
        }
            const crosshairPosElement = document.getElementById('crosshair-position');
            if (crosshairPosElement) {
                crosshairPosElement.textContent = `${position[0]}, ${position[1]}, ${position[2]}`;
            }
    }

    updatePixelValue(position) {
        if (!this.volume) return;
        try {
            const pixelValue = this.volume.getScalarDataAtIJK(position);
            const pixelElement = document.getElementById('pixel-value');
            if (pixelElement) pixelElement.textContent = `Pixel Value: ${pixelValue}`;
        } catch (e) {
            // ignore
        }
    }

    handleCrosshairMoved(event) {
        const { position } = event.detail;
        this.updateCrosshairPosition(position);
    }

    updateSliceInfo(position) {
        if (!this.volume) return;
        const { dimensions } = this.volume;
        const sliceElement = document.getElementById('slice-info');
        if (sliceElement) {
            const axialSlice = position[2] + 1;
            const sagittalSlice = position[0] + 1;
            const coronalSlice = position[1] + 1;
            sliceElement.innerHTML = `
                Axial: ${axialSlice}/${dimensions[2]}<br>
                Sagittal: ${sagittalSlice}/${dimensions[0]}<br>
                Coronal: ${coronalSlice}/${dimensions[1]}
            `;
        }
    }

    renderViewports() {
        this.renderingEngine.renderViewports(Object.values(this.viewportIds));
    }

    resetView() {
        // 1. Reset crosshair về giữa
        this.setCrosshairToCenter();
        // 2. Reset zoom về 1 cho tất cả viewport
        this.setZoom(1);
        // 3. Reset window/level về mặc định (ví dụ: center=50, width=400)
        if (this.viewports && this.viewports.length) {
            this.viewports.forEach(vp => {
                if (vp.setProperties) {
                    vp.setProperties({ windowCenter: 50, windowWidth: 400 });
                }
            });
        }
        // 4. Reset slice của cả 3 viewport về slice đầu tiên (slice 0)
        if (this.viewports && this.viewports.length) {
            this.viewports.forEach(vp => {
                if (vp.setSlice) {
                    vp.setSlice(0);
                }
            });
        }
        // 5. Cập nhật lại slider và text UI
        const zoomSlider = document.getElementById('zoom-level');
        const zoomValue = document.getElementById('zoom-level-value');
        if (zoomSlider) zoomSlider.value = 100;
        if (zoomValue) zoomValue.textContent = '100%';
        const windowCenterSlider = document.getElementById('window-center');
        const windowWidthSlider = document.getElementById('window-width');
        const windowCenterValue = document.getElementById('window-center-value');
        const windowWidthValue = document.getElementById('window-width-value');
        if (windowCenterSlider) windowCenterSlider.value = 50;
        if (windowWidthSlider) windowWidthSlider.value = 400;
        if (windowCenterValue) windowCenterValue.textContent = 50;
        if (windowWidthValue) windowWidthValue.textContent = 400;
        // 6. Render lại viewports
        this.renderViewports();
    }

    setZoom(zoomValue) {
        // Đặt zoom cho tất cả viewport
        this.viewports.forEach(vp => {
            if (vp.setZoom) vp.setZoom(zoomValue);
        });
        // Cập nhật UI
        const zoomValueSpan = document.getElementById('zoom-level-value');
        if (zoomValueSpan) zoomValueSpan.textContent = Math.round(zoomValue * 100) + '%';
        // Render lại viewports để cập nhật theo tỉ lệ zoom mới
        this.renderViewports();
    }



    destroy() {
        if (this.renderingEngine) {
            this.renderingEngine.destroy();
        }
        cornerstone.eventTarget.removeEventListener(
            cornerstoneTools.Enums.Events.CROSSHAIRS_MOVED,
            this.handleCrosshairMoved.bind(this)
        );
    }
}

export default VolumeViewer;
