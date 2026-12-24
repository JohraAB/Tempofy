import { Platform, useWindowDimensions } from 'react-native';
import { TEACHER_MIN_HEIGHT, TEACHER_MIN_WIDTH } from '../../helpers/teacherLayout';

/**
 * Whether there is room for the teacher view: on an iPad or a large Android
 * tablet, unless the window is narrow because another app is beside it. Never
 * on an iPhone, whatever its size.
 */
export const useTeacherRoom = (): boolean => {
    const { width, height } = useWindowDimensions();
    const tablet = Platform.OS !== 'ios' || Platform.isPad;
    return tablet && width >= TEACHER_MIN_WIDTH && height >= TEACHER_MIN_HEIGHT;
};
