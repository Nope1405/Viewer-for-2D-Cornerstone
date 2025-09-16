/**
 * DICOM Loader Module
 * Handles DICOM file loading and parsing for the medical imaging tool
 * TRỌNG TÂM: Lấy orientation (imageOrientationPatient) phục vụ dựng hình đúng hướng.
 */

import * as cornerstone from '@cornerstonejs/core';
import * as cornerstoneDICOMImageLoader from '@cornerstonejs/dicom-image-loader';
import * as dicomParser from 'dicom-parser';

class DicomLoader {
    /**
     * Khởi tạo loader, đảm bảo cornerstone đã sẵn sàng
     */
    constructor() {
        if (!cornerstone.imageLoader) {
            throw new Error('Cornerstone not properly initialized');
        }
        this.initializeDicomLoader();
    }

    /**
     * Khởi tạo DICOM image loader với các external dependency
     */
    initializeDicomLoader() {
        try {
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
     * Load một file DICOM, trả về object gồm image, imageId, metadata
     */
    async loadDicomFile(file) {
        if (!file || !this.isDicomFile(file)) {
            throw new Error('Invalid DICOM file');
        }
        const arrayBuffer = await file.arrayBuffer();
        const byteArray = new Uint8Array(arrayBuffer);
        const blob = new Blob([byteArray], { type: 'application/dicom' });
        const imageId = cornerstoneDICOMImageLoader.wadouri.fileManager.add(blob);
        const image = await cornerstone.imageLoader.loadImage(imageId);
        const metadata = this.extractMetadata(image);
        return { image, imageId, metadata, fileName: file.name };
    }

    /**
     * Load nhiều file DICOM, trả về mảng các object đã load thành công
     * Sắp xếp theo instanceNumber nếu có, nếu không thì theo tọa độ Z (ImagePositionPatient[2])
     */
    async loadMultipleDicomFiles(files) {
        const loadPromises = Array.from(files).map(file => this.loadDicomFile(file));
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
        // Sắp xếp lát cắt theo instanceNumber hoặc theo tọa độ Z nếu không có instanceNumber
        successful.sort((a, b) => {
            if (a.metadata.instanceNumber && b.metadata.instanceNumber) {
                return a.metadata.instanceNumber - b.metadata.instanceNumber;
            }
            const aZ = a.metadata.imagePositionPatient ? a.metadata.imagePositionPatient[2] : 0;
            const bZ = b.metadata.imagePositionPatient ? b.metadata.imagePositionPatient[2] : 0;
            return aZ - bZ;
        });
        return successful;
    }

    /**
     * Kiểm tra file có phải là DICOM không (dựa vào extension và mime type)
     */
    isDicomFile(file) {
        const validExtensions = ['.dcm', '.dicom', '.DCM', '.DICOM'];
        const hasValidExtension = validExtensions.some(ext => 
            file.name.toLowerCase().endsWith(ext.toLowerCase())
        );
        const hasValidMimeType = file.type === 'application/dicom' || 
                                file.type === 'application/octet-stream' ||
                                file.type === '';
        return hasValidExtension && hasValidMimeType;
    }

    /**
     * Trích xuất metadata từ image cornerstone
     * PHẦN QUAN TRỌNG: Lấy orientation (imageOrientationPatient) để phục vụ dựng hình đúng hướng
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
            instanceNumber: 0,
            imageOrientationPatient: null,
            imagePositionPatient: null // Thêm để sort theo tọa độ Z nếu cần
        };

        try {
            const imageId = image.imageId;
            // Lấy metadata cơ bản từ cornerstone metaData provider
            if (imageId) {
                const generalImageModule = cornerstone.metaData.get('generalImageModule', imageId);
                const patientModule = cornerstone.metaData.get('patientModule', imageId);
                const generalStudyModule = cornerstone.metaData.get('generalStudyModule', imageId);
                const imagePixelModule = cornerstone.metaData.get('imagePixelModule', imageId);
                const imagePlaneModule = cornerstone.metaData.get('imagePlaneModule', imageId);

                if (patientModule?.patientName) metadata.patientName = patientModule.patientName;
                if (generalStudyModule?.studyDate) metadata.studyDate = generalStudyModule.studyDate;
                if (generalImageModule?.modality) metadata.modality = generalImageModule.modality;
                if (generalImageModule?.instanceNumber) metadata.instanceNumber = parseInt(generalImageModule.instanceNumber, 10);
                if (imagePixelModule?.pixelSpacing) {
                    const spacing = imagePixelModule.pixelSpacing;
                    metadata.pixelSpacing = Array.isArray(spacing) ? `${spacing[0]} x ${spacing[1]}` : spacing.toString();
                }
                // Lấy orientation và position từ imagePlaneModule
                if (imagePlaneModule?.imageOrientationPatient) {
                    metadata.imageOrientationPatient = imagePlaneModule.imageOrientationPatient;
                }
                if (imagePlaneModule?.imagePositionPatient) {
                    metadata.imagePositionPatient = imagePlaneModule.imagePositionPatient;
                }
            }

            // Nếu chưa có orientation, thử lấy trực tiếp từ DICOM tag (raw)
            if (!metadata.imageOrientationPatient && image.data && typeof image.data.string === 'function') {
                const orientationStr = image.data.string('x00200037');
                if (orientationStr) {
                    const arr = orientationStr.split('\\').map(Number);
                    if (arr.length === 6) metadata.imageOrientationPatient = arr;
                }
            }
            // Nếu chưa có position, thử lấy trực tiếp từ DICOM tag (raw)
            if (!metadata.imagePositionPatient && image.data && typeof image.data.string === 'function') {
                const posStr = image.data.string('x00200032');
                if (posStr) {
                    const arr = posStr.split('\\').map(Number);
                    if (arr.length === 3) metadata.imagePositionPatient = arr;
                }
            }
        } catch (error) {
            // Nếu không lấy được metadata cũng không throw, chỉ log
            console.warn('Could not extract all metadata:', error);
        }

        return metadata;
    }
}

export default DicomLoader;