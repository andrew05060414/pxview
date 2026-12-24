import React, { Component } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import moment from 'moment';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { withTheme, Text, Button } from 'react-native-paper';
import DateTimePicker from 'react-native-modal-datetime-picker';
import { connectLocalization } from '../../components/Localization';
import {
  Card,
  GlassBackground,
  ListGroup,
  rowChevron,
  rowIcon,
} from '../../components/GroupedList';
import PXListItem from '../../components/PXListItem';
import { globalStyles } from '../../styles';

const styles = StyleSheet.create({
  content: {
    flex: 1,
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  info: {
    flex: 1,
    marginLeft: 10,
  },
  searchFilterButtonContainer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  confirmButton: {
    borderRadius: 24,
  },
  confirmButtonContent: {
    paddingVertical: 4,
  },
});

class SearchFilterPeriodDateModal extends Component {
  constructor(props) {
    super(props);
    const { startDate, endDate } = props.route.params;
    this.state = {
      isStartDatePickerVisible: false,
      isEndDatePickerVisible: false,
      startDate: startDate || moment().subtract(7, 'day').format('YYYY-MM-DD'),
      endDate: endDate || moment().format('YYYY-MM-DD'),
    };
  }

  componentDidMount() {
    const { navigation } = this.props;
    // The pickers are drawn above all screens, also above the page of a link
    // that arrives from another app.
    this.unsubscribeBlur = navigation.addListener('blur', this.closePickers);
  }

  componentWillUnmount() {
    this.unsubscribeBlur();
  }

  closePickers = () => {
    this.setState({
      isStartDatePickerVisible: false,
      isEndDatePickerVisible: false,
    });
  };

  handleOnPressStartDate = () => {
    this.setState({
      isStartDatePickerVisible: true,
    });
  };

  handleOnPressEndDate = () => {
    this.setState({
      isEndDatePickerVisible: true,
    });
  };

  handleOnConfirmStartDatePicker = (date) => {
    const { endDate } = this.state;
    const sd = moment(date);
    const ed = moment(endDate);
    const newState = {
      startDate: sd.format('YYYY-MM-DD'),
      isStartDatePickerVisible: false,
    };
    if (ed.diff(sd, 'years', true) > 1) {
      newState.endDate = sd.clone().add(1, 'years').format('YYYY-MM-DD');
    }
    this.setState(newState);
  };

  handleOnConfirmEndDatePicker = (date) => {
    const { startDate } = this.state;
    const ed = moment(date);
    const sd = moment(startDate);
    const newState = {
      endDate: ed.format('YYYY-MM-DD'),
      isEndDatePickerVisible: false,
    };
    if (ed.diff(sd, 'years', true) > 1) {
      newState.startDate = ed.clone().subtract(1, 'years').format('YYYY-MM-DD');
    }
    this.setState(newState);
  };

  handleOnCancelStartDatePicker = () => {
    this.setState({
      isStartDatePickerVisible: false,
    });
  };

  handleOnCancelEndDatePicker = () => {
    this.setState({
      isEndDatePickerVisible: false,
    });
  };

  handleOnPressConfirm = () => {
    const { onConfirmPeriodDate } = this.props.route.params;
    const { startDate, endDate } = this.state;
    onConfirmPeriodDate(startDate, endDate);
  };

  render() {
    const { i18n, theme } = this.props;
    const {
      startDate,
      endDate,
      isStartDatePickerVisible,
      isEndDatePickerVisible,
    } = this.state;
    return (
      <SafeAreaView
        edges={['left', 'right', 'bottom']}
        style={[
          globalStyles.container,
          { backgroundColor: theme.colors.background },
        ]}
      >
        <GlassBackground />
        <View style={styles.content}>
          <ListGroup>
            <PXListItem
              key="startDate"
              title={i18n.searchPeriodStartDate}
              description={startDate}
              left={rowIcon('calendar-outline')}
              right={rowChevron}
              onPress={this.handleOnPressStartDate}
            />
            <PXListItem
              key="endDate"
              title={i18n.searchPeriodEndDate}
              description={endDate}
              left={rowIcon('calendar-outline')}
              right={rowChevron}
              onPress={this.handleOnPressEndDate}
            />
          </ListGroup>
          <Card>
            <View style={styles.infoCard}>
              <Ionicons
                name="information-circle-outline"
                size={20}
                color={theme.colors.text}
              />
              <Text style={styles.info}>{i18n.searchPeriodInfo}</Text>
            </View>
          </Card>
        </View>
        <View style={styles.searchFilterButtonContainer}>
          <Button
            mode="contained"
            style={styles.confirmButton}
            contentStyle={styles.confirmButtonContent}
            onPress={this.handleOnPressConfirm}
          >
            {i18n.ok}
          </Button>
        </View>
        <DateTimePicker
          isVisible={isStartDatePickerVisible}
          date={moment(startDate).toDate()}
          cancelTextIOS={i18n.cancel}
          confirmTextIOS={i18n.ok}
          customTitleContainerIOS={<View />}
          onConfirm={this.handleOnConfirmStartDatePicker}
          onCancel={this.handleOnCancelStartDatePicker}
          minimumDate={new Date('2007-09-13')}
          maximumDate={moment(endDate).toDate()}
        />
        <DateTimePicker
          isVisible={isEndDatePickerVisible}
          date={moment(endDate).toDate()}
          onConfirm={this.handleOnConfirmEndDatePicker}
          onCancel={this.handleOnCancelEndDatePicker}
          minimumDate={moment(startDate).toDate()}
          maximumDate={moment().toDate()}
        />
      </SafeAreaView>
    );
  }
}

export default withTheme(connectLocalization(SearchFilterPeriodDateModal));
