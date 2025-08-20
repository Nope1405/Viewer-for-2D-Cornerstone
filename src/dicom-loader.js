/**
 * DICOM Loader Module
 * Handles DICOM file loading and parsing for the medical imaging tool
 */

import * as cornerstone from '@cornerstonejs/core';
import * as cornerstoneDICOMImageLoader from '@cornerstonejs/dicom-image-loader';
import * as dicomParser from 'dicom-parser';

class DicomLoader {
    constructor() {
        // Kiểm tra cornerstone đã được khởi tạo
        if (!cornerstone.imageLoader) {
            throw new Error('Cornerstone not properly initialized');
        }
        this.initializeDicomLoader();
    }

    /**
     * Initialize DICOM image loader with Cornerstone
     */
    initializeDicomLoader() {
        try {
            // Initialize the DICOM image loader
            cornerstoneDICOMImageLoader.init({
                cornerstone,
                dicomParser
            });
            
            console.log('DICOM loader initialized successfully');
        } catch (error) {
            console.error('Error initializing DICOM loader:', error);
        }
    }

    /**
     * Load DICOM file from File object
     * @param {File} file - DICOM file from file input
     * @returns {Promise<Object>} Promise resolving to image data and metadata
     */
    async loadDicomFile(file) {
        // Thêm logging để debug
        console.log('Starting to load file:', file);
    
        try {
            // Kiểm tra file
            if (!file || !this.isDicomFile(file)) {
                throw new Error('Invalid DICOM file');
            }

            const arrayBuffer = await file.arrayBuffer();
            const byteArray = new Uint8Array(arrayBuffer);
            
            // Log kích thước file
            console.log('File size:', byteArray.length, 'bytes');
            
            // Tạo blob URL
            const blob = new Blob([byteArray], { type: 'application/dicom' });
            const imageId = cornerstoneDICOMImageLoader.wadouri.fileManager.add(blob);
            
            // Load ảnh
            const image = await cornerstone.imageLoader.loadImage(imageId);
            const metadata = this.extractMetadata(image);
            
            return {
                image,
                imageId,
                metadata,
                fileName: file.name
            };
        } catch (error) {
            console.error('Error in loadDicomFile:', error);
            throw error;
        }
    }

    /**
     * Load multiple DICOM files
     * @param {FileList} files - Multiple DICOM files
     * @returns {Promise<Array>} Promise resolving to array of loaded images
     */
    async loadMultipleDicomFiles(files) {
        const loadPromises = Array.from(files).map(file => this.loadDicomFile(file));
        
        try {
            const results = await Promise.allSettled(loadPromises);
            const successful = [];
            
            results.forEach((result, index) => {
                if (result.status === 'fulfilled') {
                    successful.push(result.value);
                }
            });
            
            if (successful.length < 1) {
                throw new Error('No valid DICOM slices loaded');
            }
            
            // Sắp xếp theo instanceNumber
            successful.sort((a, b) => a.metadata.instanceNumber - b.metadata.instanceNumber);
            
            // Lấy thông tin từ lát cắt đầu tiên
            const firstImage = successful[0].image;
            const { width, height } = firstImage;
            const numSlices = successful.length;
            const TypedArray = firstImage.getPixelData().constructor;
            const pixelData = new TypedArray(width * height * numSlices);
            successful.forEach((slice, i) => {
                pixelData.set(slice.image.getPixelData(), i * width * height);
            });
            
            return {
                pixelData,
                dimensions: { width, height, depth: numSlices },
                metadata: successful[0].metadata
            };
        } catch (error) {
            throw new Error(`Failed to load DICOM files: ${error.message}`);
        }
    }

    /**
     * Check if file is a valid DICOM file
     * @param {File} file - File to check
     * @returns {boolean} True if file appears to be DICOM
     */
    isDicomFile(file) {
        // Check file extension
        const validExtensions = ['.dcm', '.dicom', '.DCM', '.DICOM'];
        const hasValidExtension = validExtensions.some(ext => 
            file.name.toLowerCase().endsWith(ext.toLowerCase())
        );
        
        // Check MIME type (some browsers set this)
        const hasValidMimeType = file.type === 'application/dicom' || 
                                file.type === 'application/octet-stream' ||
                                file.type === '';
        
        return hasValidExtension && hasValidMimeType;
    }

    /**
     * Extract metadata from loaded DICOM image
     * @param {Object} image - Cornerstone image object
     * @returns {Object} Extracted metadata
     */
    extractMetadata(image) {
        const metadata = {
            patientName: 'Unknown',
            studyDate: 'Unknown',
            modality: 'Unknown',
            dimensions: `${image.width} x ${image.height}`,
            pixelSpacing: 'Unknown',
            windowCenter: image.windowCenter || 'Unknown',
            windowWidth: image.windowWidth || 'Unknown',
            intercept: image.intercept || 0,
            slope: image.slope || 1,
            instanceNumber: 0 
        };

        try {
            // Try to get metadata from the image data using cornerstone metadata providers
            const imageId = image.imageId;
            
            if (imageId) {
                // Use Cornerstone's metadata providers to get DICOM data
                const generalImageModule = cornerstone.metaData.get('generalImageModule', imageId);
                const patientModule = cornerstone.metaData.get('patientModule', imageId);
                const generalStudyModule = cornerstone.metaData.get('generalStudyModule', imageId);
                const imagePixelModule = cornerstone.metaData.get('imagePixelModule', imageId);
                
                // Extract patient name
                if (patientModule && patientModule.patientName) {
                    metadata.patientName = patientModule.patientName;
                }
                
                // Extract study date
                if (generalStudyModule && generalStudyModule.studyDate) {
                    metadata.studyDate = generalStudyModule.studyDate;
                }
                
                // Extract modality
                if (generalImageModule && generalImageModule.modality) {
                    metadata.modality = generalImageModule.modality;
                }
                if (generalImageModule && generalImageModule.instanceNumber) {
                metadata.instanceNumber = parseInt(generalImageModule.instanceNumber, 10);
            }
                // Extract pixel spacing
                if (imagePixelModule && imagePixelModule.pixelSpacing) {
                    const spacing = imagePixelModule.pixelSpacing;
                    if (Array.isArray(spacing)) {
                        metadata.pixelSpacing = `${spacing[0]} x ${spacing[1]}`;
                    } else {
                        metadata.pixelSpacing = spacing.toString();
                    }
                }
            }
            
            // Fallback: try to access data directly from image object
            if (image.data && typeof image.data === 'object') {
                // Check if we have direct access to DICOM elements
                if (image.data.elements) {
                    const elements = image.data.elements;
                    
                    // Patient name (0010,0010)
                    if (elements.x00100010 && elements.x00100010.vr === 'PN') {
                        metadata.patientName = elements.x00100010.value || 'Unknown';
                    }
                    
                    // Study date (0008,0020)
                    if (elements.x00080020 && elements.x00080020.vr === 'DA') {
                        metadata.studyDate = elements.x00080020.value || 'Unknown';
                    }
                    
                    // Modality (0008,0060)
                    if (elements.x00080060 && elements.x00080060.vr === 'CS') {
                        metadata.modality = elements.x00080060.value || 'Unknown';
                    }
                    
                    // Pixel spacing (0028,0030)
                    if (elements.x00280030 && elements.x00280030.vr === 'DS') {
                        metadata.pixelSpacing = elements.x00280030.value || 'Unknown';
                    }
                }
            }
        } catch (error) {
            console.warn('Could not extract all metadata:', error);
            console.warn('Available image properties:', Object.keys(image));
            if (image.data) {
                console.warn('Available data properties:', Object.keys(image.data));
            }
        }

        return metadata;
    }
}

export default DicomLoader;