import React, { useState } from 'react';
import {
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Building2, Check, ChevronDown, X } from 'lucide-react-native';
import { COLORS } from '../theme/theme';
import { Branch } from '../types/mydoc';

interface ClinicHeaderProps {
  title: string;
  subtitle?: string;
  badgeText?: string;
  branches: Branch[];
  selectedBranchId: number;
  onSelectBranch: (branchId: number) => void;
}

export const ClinicHeader: React.FC<ClinicHeaderProps> = ({
  title,
  subtitle,
  badgeText,
  branches,
  selectedBranchId,
  onSelectBranch,
}) => {
  const [modalVisible, setModalVisible] = useState(false);

  const selectedBranch =
    branches.find((b) => b.id === selectedBranchId) ??
    branches[0] ?? { id: selectedBranchId, name: `Филиал #${selectedBranchId}` };

  return (
    <View style={styles.wrapper}>
      <View style={styles.topRow}>
        <View style={styles.titleBlock}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {badgeText ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badgeText}</Text>
          </View>
        ) : null}
      </View>

      <TouchableOpacity
        style={styles.branchSelector}
        onPress={() => setModalVisible(true)}
        activeOpacity={0.75}
      >
        <View style={styles.branchLeft}>
          <Building2 size={18} color={COLORS.primaryDark} />
          <View style={{ flex: 1 }}>
            <Text style={styles.branchLabel}>Клиника / филиал</Text>
            <Text style={styles.branchName} numberOfLines={1}>
              {selectedBranch.name}
            </Text>
          </View>
        </View>
        <ChevronDown size={18} color={COLORS.textSecondary} />
      </TouchableOpacity>

      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Выберите филиал</Text>
              <TouchableOpacity
                onPress={() => setModalVisible(false)}
                style={styles.closeBtn}
              >
                <X size={20} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalHint}>
              Данные клиник полностью изолированы по выбранному филиалу.
            </Text>

            <FlatList
              data={branches}
              keyExtractor={(item) => String(item.id)}
              ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
              renderItem={({ item }) => {
                const active = item.id === selectedBranchId;
                return (
                  <TouchableOpacity
                    style={[
                      styles.branchOption,
                      active && styles.branchOptionActive,
                    ]}
                    onPress={() => {
                      onSelectBranch(item.id);
                      setModalVisible(false);
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.branchOptionName,
                          active && { color: COLORS.primaryDark },
                        ]}
                      >
                        {item.name}
                      </Text>
                      {item.address ? (
                        <Text style={styles.branchOptionAddress}>
                          {item.address}
                        </Text>
                      ) : null}
                    </View>
                    {active ? (
                      <Check size={20} color={COLORS.primaryDark} />
                    ) : null}
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: COLORS.white,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  titleBlock: {
    flex: 1,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  subtitle: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  badge: {
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.primaryDark,
  },
  branchSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 48,
  },
  branchLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  branchLabel: {
    fontSize: 11,
    color: COLORS.textSecondary,
    fontWeight: '500',
  },
  branchName: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '70%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  closeBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: COLORS.background,
  },
  modalHint: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginBottom: 14,
  },
  branchOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
    minHeight: 54,
  },
  branchOptionActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primarySoft,
  },
  branchOptionName: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  branchOptionAddress: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
});
