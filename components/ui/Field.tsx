import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native'
import { color, radius, size, space, type as typeScale } from '@/lib/theme'

type Props = {
  label: string
  value: string
  onChangeText: (value: string) => void
} & Pick<
  TextInputProps,
  | 'placeholder'
  | 'secureTextEntry'
  | 'keyboardType'
  | 'autoCapitalize'
  | 'autoCorrect'
  | 'editable'
  | 'multiline'
  | 'onBlur'
  | 'onFocus'
  | 'returnKeyType'
  | 'maxLength'
>

export function Field({ label, value, onChangeText, multiline = false, editable = true, ...input }: Props) {
  return (
    <View style={styles.wrap}>
      <Text style={typeScale.label}>{label}</Text>
      <TextInput
        {...input}
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        editable={editable}
        multiline={multiline}
        placeholderTextColor={color.textMuted}
        cursorColor={color.accent}
        selectionColor={color.accent}
        underlineColorAndroid="transparent"
        style={[styles.input, typeScale.body, multiline ? styles.multiline : null, editable ? null : styles.disabled]}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    gap: space.gap,
  },
  input: {
    height: size.field,
    borderRadius: radius.field,
    backgroundColor: color.fieldFill,
    paddingHorizontal: space.rowY,
  },
  multiline: {
    height: undefined,
    minHeight: size.field * 2,
    paddingVertical: space.rowY,
    textAlignVertical: 'top',
  },
  disabled: {
    opacity: 0.45,
  },
})
