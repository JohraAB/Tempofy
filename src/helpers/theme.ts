import { createTheme, darkColors } from '@rneui/themed';
import { colors } from '../theme';

// The RNEUI theme, for the screens that are not rebuilt yet (Tracks, Settings,
// the player). New screens take their colours and type from src/theme.
export const theme = createTheme({
    mode: 'dark',
    darkColors: {
        background: colors.ground,
        primary: colors.primary,
    },
    components: {
        Button: {
            containerStyle: {
                borderRadius: 30,
            }
        },
        ListItemSubtitle: {
            style: {
                color: darkColors.grey3
            }
        }
    }
});
